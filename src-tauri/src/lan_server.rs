use std::collections::{HashMap, HashSet};
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::path::PathBuf;
use std::sync::{Arc, RwLock};
use std::time::{SystemTime, UNIX_EPOCH};

use axum::extract::ws::{Message, WebSocket};
use axum::extract::{ConnectInfo, Path, Query, State, WebSocketUpgrade};
use axum::http::{header, HeaderMap, HeaderValue, Method, StatusCode, Uri};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use futures_util::{SinkExt, StreamExt};
use rand::rngs::OsRng;
use rand::RngCore;
use rust_embed::RustEmbed;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use subtle::ConstantTimeEq;
use tokio::net::TcpListener;
use tokio::sync::mpsc;
use tower_http::cors::{AllowOrigin, Any, CorsLayer};

use crate::audio_bridge;
use crate::windows_host::{self, EngineInstallStatus, UpdateInstallStatus};

pub(crate) const APP_VERSION: &str = "1.2.0";
const DEFAULT_LAN_PORT: u16 = 47321;
const MAX_ROOM_MESSAGES: usize = 400;
const MAX_ROOM_CLIPBOARD: usize = 40;
const MAX_ROOM_GALLERY: usize = 60;
const ROOM_TTL_MS: u64 = 30 * 24 * 60 * 60 * 1000;
const DEFAULT_GITHUB_REPO: &str = "abdelghani-dari/AD-Rusty";

static LAST_AUDIO_WRITE_MS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

#[derive(RustEmbed)]
#[folder = "../dist"]
struct DistAssets;

fn parse_semver_triple(v: &str) -> (u32, u32, u32) {
    let clean = v.trim().trim_start_matches(['v', 'V']);
    let mut parts = clean.split('.').map(|s| {
        s.chars()
            .take_while(|c| c.is_ascii_digit())
            .collect::<String>()
            .parse::<u32>()
            .unwrap_or(0)
    });
    let major = parts.next().unwrap_or(0);
    let minor = parts.next().unwrap_or(0);
    let patch = parts.next().unwrap_or(0);
    (major, minor, patch)
}

fn is_semver_newer(candidate: &str, base: &str) -> bool {
    parse_semver_triple(candidate) > parse_semver_triple(base)
}

fn active_web_ota_version() -> Option<String> {
    let dir = windows_host::web_ota_dir();
    if !dir.join("index.html").is_file() {
        return None;
    }
    let raw = std::fs::read_to_string(dir.join("version.txt")).ok()?;
    let ver = raw.trim().trim_start_matches(['v', 'V']).to_string();
    if !ver.is_empty() && is_semver_newer(&ver, APP_VERSION) {
        Some(ver)
    } else {
        None
    }
}

fn effective_app_version() -> String {
    active_web_ota_version().unwrap_or_else(|| APP_VERSION.to_string())
}

fn saved_network_controls_json() -> Value {
    windows_host::load_saved_network_controls()
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn random_hex(bytes: usize) -> String {
    let mut buf = vec![0u8; bytes];
    OsRng.fill_bytes(&mut buf);
    hex::encode(buf)
}

fn random_b64url(bytes: usize) -> String {
    let mut buf = vec![0u8; bytes];
    OsRng.fill_bytes(&mut buf);
    URL_SAFE_NO_PAD.encode(&buf)
}

fn generate_six_digit_pin() -> String {
    let mut buf = [0u8; 4];
    OsRng.fill_bytes(&mut buf);
    let n = u32::from_be_bytes(buf) % 900_000;
    format!("{:06}", 100_000 + n)
}

fn hash_pin(pin: &str, salt: &str) -> String {
    let mut digest = Sha256::new();
    digest.update(salt.as_bytes());
    digest.update(b":");
    digest.update(pin.as_bytes());
    let mut out = digest.finalize();
    for _ in 0..8192 {
        let mut h = Sha256::new();
        h.update(&out);
        h.update(salt.as_bytes());
        out = h.finalize();
    }
    hex::encode(out)
}

fn safe_eq(a: &str, b: &str) -> bool {
    if a.is_empty() || b.is_empty() || a.len() != b.len() {
        return false;
    }
    bool::from(a.as_bytes().ct_eq(b.as_bytes()))
}

fn is_private_lan_ipv4(ip: Ipv4Addr) -> bool {
    let [a, b, _, _] = ip.octets();
    (a == 192 && b == 168) || a == 10 || (a == 172 && (16..=31).contains(&b))
}

fn detect_lan_ip() -> String {
    if let Ok(IpAddr::V4(ip)) = local_ip_address::local_ip() {
        if !ip.is_loopback() && !ip.is_unspecified() && !ip.is_link_local() {
            return ip.to_string();
        }
    }
    if let Ok(ifaces) = local_ip_address::list_afinet_netifas() {
        for (_name, ip) in &ifaces {
            if let IpAddr::V4(v4) = ip {
                if is_private_lan_ipv4(*v4) {
                    return v4.to_string();
                }
            }
        }
        for (_name, ip) in &ifaces {
            if let IpAddr::V4(v4) = ip {
                if !v4.is_loopback() && !v4.is_unspecified() && !v4.is_link_local() {
                    return v4.to_string();
                }
            }
        }
    }
    "127.0.0.1".to_string()
}

fn is_allowed_local_origin(origin: &str) -> bool {
    if origin.is_empty() {
        return true;
    }
    let lower = origin.to_ascii_lowercase();
    if lower == "http://localhost"
        || lower == "https://localhost"
        || lower == "capacitor://localhost"
        || lower.starts_with("http://localhost:")
        || lower.starts_with("https://localhost:")
        || lower.starts_with("http://127.0.0.1:")
        || lower.starts_with("http://192.168.")
        || lower.starts_with("http://10.")
        || lower.starts_with("http://172.")
    {
        return true;
    }
    false
}

fn state_file_path() -> Option<PathBuf> {
    if let Ok(local_app) = std::env::var("LOCALAPPDATA") {
        let dir = PathBuf::from(local_app).join("AD-Rusty");
        let _ = std::fs::create_dir_all(&dir);
        return Some(dir.join("rooms-state.json"));
    }
    if let Ok(home) = std::env::var("HOME") {
        let dir = PathBuf::from(home).join(".ad-rusty");
        let _ = std::fs::create_dir_all(&dir);
        return Some(dir.join("rooms-state.json"));
    }
    None
}

#[derive(Clone, Serialize, Deserialize)]
struct PinGrant {
    grant: String,
    #[serde(rename = "expiresAt")]
    expires_at: u64,
}

#[derive(Clone)]
struct ConnectedClient {
    tx: mpsc::UnboundedSender<Message>,
    peer: Value,
    role: String,
    device_uid: String,
    last_seen_at: u64,
    public_jwk: Option<Value>,
}

struct ActiveRoom {
    room_id: String,
    token: String,
    pin_salt: String,
    pin_hash: String,
    pin_attempts: Vec<u64>,
    pin_grants: HashMap<String, PinGrant>,
    created_at: u64,
    last_activity_at: u64,
    clients: HashMap<String, ConnectedClient>,
    state: Value,
}

#[derive(Serialize, Deserialize)]
struct PersistedRoom {
    room_id: String,
    token: String,
    pin_salt: String,
    pin_hash: String,
    pin_grants: Vec<PinGrant>,
    created_at: u64,
    last_activity_at: u64,
    security: Value,
    messages: Value,
    clipboard: Value,
    macros: Value,
    proximity: Value,
}

#[derive(Clone, Serialize, Deserialize)]
struct PersistedPair {
    pair_id: String,
    updated_at: u64,
    messages: Value,
    clipboard: Value,
    macros: Value,
}

#[derive(Serialize, Deserialize)]
struct PersistedFile {
    version: u32,
    rooms: Vec<PersistedRoom>,
    #[serde(default)]
    pairs: Vec<PersistedPair>,
}

#[derive(Clone)]
struct DesktopIslandPrefs {
    dynamic_island_enabled: bool,
    msg_notifs: bool,
    msg_preview: bool,
    access_notifs: bool,
    theme: String,
    accent: String,
}

impl Default for DesktopIslandPrefs {
    fn default() -> Self {
        Self {
            dynamic_island_enabled: true,
            msg_notifs: true,
            msg_preview: true,
            access_notifs: true,
            theme: "slate".to_string(),
            accent: "blue".to_string(),
        }
    }
}

fn push_desktop_alert_if_background(
    state: &Arc<AppState>,
    id: &str,
    kind: &str,
    title: &str,
    subtitle: &str,
    count_text: &str,
    tone: &str,
    interactive: bool,
) {
    let prefs = state
        .desktop_prefs
        .read()
        .map(|g| g.clone())
        .unwrap_or_default();
    if kind == "message" && !prefs.msg_notifs {
        return;
    }
    if kind != "message" && !prefs.access_notifs {
        return;
    }
    let clean_title = if kind == "message" && !prefs.msg_preview {
        "New message"
    } else {
        title
    };
    let clean_sub = if kind == "message" && !prefs.msg_preview {
        "You have a new message"
    } else {
        subtitle
    };
    let payload_json = json!({
        "id": id,
        "kind": kind,
        "style": if prefs.dynamic_island_enabled { "island" } else { "toast" },
        "title": clean_title,
        "subtitle": clean_sub,
        "countText": count_text,
        "tone": tone,
        "theme": prefs.theme,
        "accent": prefs.accent,
        "interactive": interactive,
        "thumbDataUrl": ""
    })
    .to_string();
    let encoded = URL_SAFE_NO_PAD.encode(payload_json.as_bytes());
    let cmd = if prefs.dynamic_island_enabled {
        format!("island:open:{encoded}")
    } else {
        format!("prompt:open:toast:{encoded}")
    };
    let _ = state.win_tx.send(cmd);
}

struct AppState {
    port: u16,
    rooms: RwLock<HashMap<String, ActiveRoom>>,
    pairs: RwLock<HashMap<String, PersistedPair>>,
    update_status: Arc<RwLock<UpdateInstallStatus>>,
    engine_install_status: Arc<RwLock<EngineInstallStatus>>,
    last_clipboard: Arc<RwLock<String>>,
    installed_apps_cache: Arc<RwLock<Vec<Value>>>,
    win_tx: std::sync::mpsc::Sender<String>,
    desktop_prefs: Arc<RwLock<DesktopIslandPrefs>>,
    keyboard_queue: Arc<RwLock<std::collections::VecDeque<(u64, String, Value)>>>,
    keyboard_seq: std::sync::atomic::AtomicU64,
    keyboard_notify: Arc<tokio::sync::Notify>,
    metrics_history: Arc<RwLock<std::collections::VecDeque<Value>>>,
    mirror_channels:
        Arc<RwLock<HashMap<String, tokio::sync::watch::Sender<Option<(u64, axum::body::Bytes)>>>>>,
    mirror_seq: std::sync::atomic::AtomicU64,
}

const MAX_PERSISTED_MESSAGES: usize = 60;
const MAX_PERSISTED_ROOMS: usize = 8;
const MAX_PERSISTED_PAIRS: usize = 8;
const MAX_INLINE_STORAGE_CHARS: usize = 128_000;
const MAX_E2EE_STORAGE_CHARS: usize = 192_000;

/// Strips giant inline base64/E2EE media payloads before disk persistence or WS init broadcast
/// so `rooms-state.json` stays < 200 KB (never 40+ MB) and startup never OOMs WebView2.
fn sanitize_message_for_storage(msg: &Value) -> Value {
    let mut out = msg.clone();
    let Some(obj) = out.as_object_mut() else {
        return out;
    };
    let huge_ct = obj
        .get("envelope")
        .and_then(|e| e.get("ct"))
        .and_then(|c| c.as_str())
        .map(|s| s.len() > MAX_E2EE_STORAGE_CHARS)
        .unwrap_or(false);
    if huge_ct {
        obj.remove("envelope");
        obj.insert("encrypted".to_string(), Value::Bool(false));
        let empty_text = obj
            .get("text")
            .and_then(|v| v.as_str())
            .map(|s| s.trim().is_empty())
            .unwrap_or(true);
        if empty_text {
            obj.insert("text".to_string(), Value::String("Media attachment".to_string()));
        }
    }
    if let Some(att) = obj.get_mut("attachment").and_then(|a| a.as_object_mut()) {
        if att
            .get("dataUrl")
            .and_then(|v| v.as_str())
            .map(|s| s.len() > MAX_INLINE_STORAGE_CHARS)
            .unwrap_or(false)
        {
            att.insert("dataUrl".to_string(), Value::String(String::new()));
        }
        if att
            .get("thumbnailDataUrl")
            .and_then(|v| v.as_str())
            .map(|s| s.len() > 80_000)
            .unwrap_or(false)
        {
            att.remove("thumbnailDataUrl");
        }
    }
    out
}

fn sanitize_messages_value(val: Option<&Value>, max_keep: usize) -> Value {
    let Some(arr) = val.and_then(|v| v.as_array()) else {
        return json!([]);
    };
    let start = arr.len().saturating_sub(max_keep);
    Value::Array(arr[start..].iter().map(sanitize_message_for_storage).collect())
}

fn lightweight_room_state_for_sync(state: &Value) -> Value {
    let mut copy = state.clone();
    if let Some(obj) = copy.as_object_mut() {
        let msgs = sanitize_messages_value(obj.get("messages"), MAX_PERSISTED_MESSAGES);
        obj.insert("messages".to_string(), msgs);
    }
    copy
}

impl AppState {
    fn enqueue_phone_keyboard(&self, room_id: &str, payload: Value) {
        let dir = payload
            .get("direction")
            .and_then(|v| v.as_str())
            .unwrap_or("to-pc");
        if dir != "to-phone" {
            return;
        }
        let seq = self
            .keyboard_seq
            .fetch_add(1, std::sync::atomic::Ordering::SeqCst)
            + 1;
        if let Ok(mut q) = self.keyboard_queue.write() {
            q.push_back((seq, room_id.to_string(), payload));
            while q.len() > 256 {
                q.pop_front();
            }
        }
        self.keyboard_notify.notify_waiters();
    }
    fn lan_origin(&self) -> String {
        let ip = detect_lan_ip();
        format!("http://{}:{}", ip, self.port)
    }

    fn local_origin(&self) -> String {
        format!("http://127.0.0.1:{}", self.port)
    }

    fn sync_pair_from_room(&self, room: &ActiveRoom) {
        let Some(pair_id) = room.state.get("pairId").and_then(|v| v.as_str()) else {
            return;
        };
        if pair_id.is_empty() {
            return;
        }
        let now = now_ms();
        let msgs = sanitize_messages_value(room.state.get("messages"), MAX_PERSISTED_MESSAGES);
        let rec = PersistedPair {
            pair_id: pair_id.to_string(),
            updated_at: now,
            messages: msgs,
            clipboard: room
                .state
                .get("clipboard")
                .cloned()
                .unwrap_or_else(|| default_clipboard(now)),
            macros: room
                .state
                .get("macros")
                .cloned()
                .unwrap_or_else(default_macros),
        };
        if let Ok(mut pguard) = self.pairs.write() {
            pguard.insert(pair_id.to_string(), rec);
        }
    }

    fn attach_or_restore_pair(&self, room: &mut ActiveRoom) -> bool {
        let pc_uid = room
            .clients
            .values()
            .find(|c| c.role == "pc")
            .and_then(|c| c.peer.get("deviceUid").and_then(|v| v.as_str()))
            .map(|s| s.to_string());
        let mob_uid = room
            .clients
            .values()
            .find(|c| c.role == "mobile")
            .and_then(|c| c.peer.get("deviceUid").and_then(|v| v.as_str()))
            .map(|s| s.to_string());
        let (Some(a), Some(b)) = (pc_uid, mob_uid) else {
            return false;
        };
        if a.is_empty() || b.is_empty() {
            return false;
        }
        let mut parts = [a, b];
        parts.sort();
        let next_pair_id = format!("{}:{}", parts[0], parts[1]);
        if room.state.get("pairId").and_then(|v| v.as_str()) == Some(next_pair_id.as_str()) {
            return false;
        }
        if let Some(obj) = room.state.as_object_mut() {
            obj.insert("pairId".to_string(), Value::String(next_pair_id.clone()));
        }
        let saved = self
            .pairs
            .read()
            .ok()
            .and_then(|g| g.get(&next_pair_id).cloned());
        if let Some(prev_pair) = saved {
            // Merge persisted messages into room state without duplicating IDs
            let mut merged: Vec<Value> = Vec::new();
            let mut seen: HashSet<String> = HashSet::new();
            if let Some(arr) = prev_pair.messages.as_array() {
                for m in arr {
                    if let Some(id) = m.get("id").and_then(|v| v.as_str()) {
                        if seen.insert(id.to_string()) {
                            merged.push(m.clone());
                        }
                    }
                }
            }
            if let Some(arr) = room.state.get("messages").and_then(|v| v.as_array()) {
                for m in arr {
                    if let Some(id) = m.get("id").and_then(|v| v.as_str()) {
                        if seen.insert(id.to_string()) {
                            merged.push(m.clone());
                        }
                    }
                }
            }
            merged.sort_by_key(|m| m.get("createdAt").and_then(|v| v.as_u64()).unwrap_or(0));
            if merged.len() > MAX_ROOM_MESSAGES {
                let start = merged.len() - MAX_ROOM_MESSAGES;
                merged = merged[start..].to_vec();
            }
            if let Some(obj) = room.state.as_object_mut() {
                obj.insert("messages".to_string(), Value::Array(merged));
                if let Some(macros_arr) = prev_pair.macros.as_array() {
                    if !macros_arr.is_empty() {
                        obj.insert("macros".to_string(), prev_pair.macros);
                    }
                }
            }
        }
        self.sync_pair_from_room(room);
        true
    }

    fn persist_rooms(&self) {
        let Some(path) = state_file_path() else {
            return;
        };
        let now = now_ms();
        let mut records: Vec<PersistedRoom> = {
            let guard = match self.rooms.read() {
                Ok(g) => g,
                Err(_) => return,
            };
            guard
                .values()
                .filter(|r| now.saturating_sub(r.last_activity_at) <= ROOM_TTL_MS)
                .map(|r| {
                    self.sync_pair_from_room(r);
                    let grants = r
                        .pin_grants
                        .values()
                        .filter(|g| g.expires_at > now)
                        .cloned()
                        .collect();
                    let msgs = sanitize_messages_value(r.state.get("messages"), MAX_PERSISTED_MESSAGES);
                    PersistedRoom {
                        room_id: r.room_id.clone(),
                        token: r.token.clone(),
                        pin_salt: r.pin_salt.clone(),
                        pin_hash: r.pin_hash.clone(),
                        pin_grants: grants,
                        created_at: r.created_at,
                        last_activity_at: r.last_activity_at,
                        security: r.state.get("security").cloned().unwrap_or_else(default_security),
                        messages: msgs,
                        clipboard: r.state.get("clipboard").cloned().unwrap_or_else(|| default_clipboard(now)),
                        macros: r.state.get("macros").cloned().unwrap_or_else(default_macros),
                        proximity: r.state.get("proximity").cloned().unwrap_or_else(|| default_proximity(now)),
                    }
                })
                .collect()
        };
        records.sort_by(|a, b| b.last_activity_at.cmp(&a.last_activity_at));
        records.truncate(MAX_PERSISTED_ROOMS);

        let mut pair_records: Vec<PersistedPair> = self
            .pairs
            .read()
            .map(|g| g.values().cloned().collect())
            .unwrap_or_default();
        pair_records.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
        pair_records.truncate(MAX_PERSISTED_PAIRS);
        for p in &mut pair_records {
            p.messages = sanitize_messages_value(Some(&p.messages), MAX_PERSISTED_MESSAGES);
        }

        let payload = PersistedFile {
            version: 2,
            rooms: records,
            pairs: pair_records,
        };
        if let Ok(serialized) = serde_json::to_string(&payload) {
            let tmp = path.with_extension("json.tmp");
            if std::fs::write(&tmp, serialized).is_ok() {
                let _ = std::fs::rename(&tmp, &path);
            }
        }
    }

    fn load_persisted_rooms(&self) {
        let Some(path) = state_file_path() else {
            return;
        };
        let file_len = std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
        // Protect against corrupt multi-hundred-MB legacy state files OOM-crashing startup
        if file_len > 96 * 1024 * 1024 {
            let _ = std::fs::remove_file(&path);
            return;
        }
        let Ok(raw) = std::fs::read_to_string(&path) else {
            return;
        };
        let Ok(parsed) = serde_json::from_str::<PersistedFile>(&raw) else {
            return;
        };
        let now = now_ms();
        if let Ok(mut pguard) = self.pairs.write() {
            for mut p in parsed.pairs.into_iter().take(MAX_PERSISTED_PAIRS) {
                if !p.pair_id.is_empty() {
                    p.messages = sanitize_messages_value(Some(&p.messages), MAX_PERSISTED_MESSAGES);
                    pguard.insert(p.pair_id.clone(), p);
                }
            }
        }
        {
            let Ok(mut guard) = self.rooms.write() else {
                return;
            };
            for rec in parsed.rooms.into_iter().take(MAX_PERSISTED_ROOMS) {
                if rec.room_id.is_empty() || rec.token.is_empty() || rec.pin_hash.is_empty() {
                    continue;
                }
                if now.saturating_sub(rec.last_activity_at) > ROOM_TTL_MS {
                    continue;
                }
                let mut grants = HashMap::new();
                for g in rec.pin_grants {
                    if g.expires_at > now {
                        grants.insert(g.grant.clone(), g);
                    }
                }
                let clean_msgs = sanitize_messages_value(Some(&rec.messages), MAX_PERSISTED_MESSAGES);
                let state = json!({
                    "roomId": rec.room_id,
                    "peers": [],
                    "messages": clean_msgs,
                    "clipboard": rec.clipboard,
                    "security": rec.security,
                    "audio": default_audio(),
                    "apps": default_apps(),
                    "processes": [],
                    "macros": rec.macros,
                    "gallery": [],
                    "proximity": rec.proximity,
                    "networkControls": saved_network_controls_json(),
                });
                guard.insert(
                    rec.room_id.clone(),
                    ActiveRoom {
                        room_id: rec.room_id,
                        token: rec.token,
                        pin_salt: rec.pin_salt,
                        pin_hash: rec.pin_hash,
                        pin_attempts: Vec::new(),
                        pin_grants: grants,
                        created_at: rec.created_at,
                        last_activity_at: rec.last_activity_at,
                        clients: HashMap::new(),
                        state,
                    },
                );
            }
        }
        // Auto-compact bloated legacy rooms-state.json (> 2 MB -> < 100 KB) immediately on startup!
        if file_len > 2 * 1024 * 1024 {
            self.persist_rooms();
        }
    }
}

fn default_security() -> Value {
    json!({
        "requirePin": true,
        "disconnectOnExit": false,
        "mutualDisconnect": false,
        "pinConfigured": true
    })
}

fn default_clipboard(now: u64) -> Value {
    json!({
        "text": "",
        "updatedBy": null,
        "updatedAt": now,
        "liveSyncEnabled": false,
        "entries": []
    })
}

fn default_audio() -> Value {
    json!({
        "masterVolume": 75,
        "masterMuted": false,
        "micMuted": false,
        "brightness": 75,
        "channels": [],
        "devices": [],
        "activePcOutputId": "",
        "activePcInputId": "",
        "activePhoneOutputId": "",
        "activePhoneInputId": ""
    })
}

fn default_apps() -> Value {
    json!([
        { "id": "app-chrome", "name": "Google Chrome", "category": "Media", "executable": "chrome.exe", "publisher": "Google", "pinned": true },
        { "id": "app-vscode", "name": "VS Code", "category": "Dev", "executable": "Code.exe", "publisher": "Microsoft", "pinned": true },
        { "id": "app-spotify", "name": "Spotify", "category": "Media", "executable": "Spotify.exe", "publisher": "Spotify AB", "pinned": true },
        { "id": "app-discord", "name": "Discord", "category": "Social", "executable": "Discord.exe", "publisher": "Discord Inc.", "pinned": true },
        { "id": "app-obs", "name": "OBS Studio", "category": "Creative", "executable": "obs64.exe", "publisher": "OBS Project", "pinned": true },
        { "id": "app-terminal", "name": "Windows Terminal", "category": "Dev", "executable": "wt.exe", "publisher": "Microsoft", "pinned": true },
        { "id": "app-steam", "name": "Steam", "category": "Games", "executable": "steam.exe", "publisher": "Valve", "pinned": false },
        { "id": "app-vlc", "name": "VLC Media Player", "category": "Media", "executable": "vlc.exe", "publisher": "VideoLAN", "pinned": false },
        { "id": "app-explorer", "name": "File Explorer", "category": "System", "executable": "explorer.exe", "publisher": "Microsoft", "pinned": false },
        { "id": "app-taskmgr", "name": "Task Manager", "category": "System", "executable": "Taskmgr.exe", "publisher": "Microsoft", "pinned": false }
    ])
}

fn default_macros() -> Value {
    json!([
        { "id": "mac-shot", "label": "Screenshot", "shortcut": "Win + Shift + S", "category": "System", "actionType": "hotkey" },
        { "id": "mac-switch", "label": "Switch App", "shortcut": "Alt + Tab", "category": "Window", "actionType": "hotkey" },
        { "id": "mac-desk", "label": "Show Desktop", "shortcut": "Win + D", "category": "Window", "actionType": "hotkey" },
        { "id": "mac-lock", "label": "Lock Screen", "shortcut": "Win + L", "category": "System", "actionType": "hotkey" }
    ])
}

fn default_proximity(now: u64) -> Value {
    json!({
        "enabled": true,
        "locked": false,
        "phoneLocked": false,
        "signalDbm": -46,
        "thresholdDbm": -78,
        "autoLockDelaySec": 8,
        "unlockRequestPending": false,
        "lastChangedAt": now
    })
}

fn sync_room_peers(room: &mut ActiveRoom) {
    let mut peers: Vec<Value> = room.clients.values().map(|c| c.peer.clone()).collect();
    if windows_host::is_supported_platform() && !room.clients.values().any(|c| c.role == "bridge") {
        peers.push(windows_host::builtin_bridge_peer(room.created_at));
    }
    if let Some(obj) = room.state.as_object_mut() {
        obj.insert("peers".to_string(), Value::Array(peers));
    }
}

fn push_pc_clipboard_to_room(room: &mut ActiveRoom, text: &str, now: u64) -> bool {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return false;
    }
    let mut h = Sha256::new();
    h.update(trimmed.as_bytes());
    let content_hash: String = hex::encode(h.finalize()).chars().take(32).collect();

    // Skip if latest PC entry already matches
    if let Some(first) = room
        .state
        .get("clipboard")
        .and_then(|c| c.get("entries"))
        .and_then(|e| e.as_array())
        .and_then(|arr| arr.iter().find(|x| x.get("sourceRole").and_then(|r| r.as_str()) == Some("pc")))
    {
        if first.get("contentHash").and_then(|x| x.as_str()) == Some(content_hash.as_str()) {
            return false;
        }
    }

    let entry = json!({
        "id": format!("clip-{}", random_hex(4)),
        "text": text.chars().take(20000).collect::<String>(),
        "contentHash": content_hash,
        "sourceRole": "pc",
        "deviceName": "Windows PC",
        "createdAt": now,
        "encrypted": false
    });

    if let Some(clip) = room.state.get_mut("clipboard").and_then(|v| v.as_object_mut()) {
        if let Some(entries) = clip.get_mut("entries").and_then(|v| v.as_array_mut()) {
            entries.retain(|e| {
                let same_role = e.get("sourceRole").and_then(|x| x.as_str()) == Some("pc");
                !(same_role && e.get("contentHash").and_then(|x| x.as_str()) == Some(content_hash.as_str()))
            });
            entries.insert(0, entry.clone());
            if entries.len() > MAX_ROOM_CLIPBOARD {
                entries.truncate(MAX_ROOM_CLIPBOARD);
            }
        }
        clip.insert("text".to_string(), Value::String(text.chars().take(20000).collect()));
        clip.insert("updatedBy".to_string(), Value::String("pc".to_string()));
        clip.insert("updatedAt".to_string(), json!(now));
    }

    let clipboard = room.state.get("clipboard").cloned().unwrap_or_else(|| default_clipboard(now));
    broadcast_room(
        room,
        &json!({ "type": "clipboard:updated", "clipboard": clipboard, "latestEntry": entry }),
        None,
    );
    true
}

fn merge_installed_apps_into_room(room: &mut ActiveRoom, scanned: &[Value]) {
    if scanned.is_empty() {
        return;
    }
    let pinned_names: HashSet<String> = room
        .state
        .get("apps")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter(|a| a.get("pinned").and_then(|p| p.as_bool()).unwrap_or(false))
                .filter_map(|a| a.get("name").and_then(|n| n.as_str()).map(|s| s.to_ascii_lowercase()))
                .collect()
        })
        .unwrap_or_default();

    let mut merged: Vec<Value> = Vec::with_capacity(scanned.len());
    for (idx, item) in scanned.iter().enumerate() {
        let mut cloned = item.clone();
        if let Some(obj) = cloned.as_object_mut() {
            let name_lower = obj
                .get("name")
                .and_then(|n| n.as_str())
                .unwrap_or("")
                .to_ascii_lowercase();
            let keep_pin = if !pinned_names.is_empty() {
                pinned_names.contains(&name_lower) || idx < 6
            } else {
                idx < 8
            };
            obj.insert("pinned".to_string(), Value::Bool(keep_pin));
        }
        merged.push(cloned);
    }

    if let Some(obj) = room.state.as_object_mut() {
        obj.insert("apps".to_string(), Value::Array(merged));
    }
    sync_app_running_flags(room);
}

fn broadcast_room(room: &ActiveRoom, payload: &Value, exclude_id: Option<&str>) {
    let Ok(text) = serde_json::to_string(payload) else {
        return;
    };
    for (id, client) in &room.clients {
        if let Some(ex) = exclude_id {
            if id == ex {
                continue;
            }
        }
        let _ = client.tx.send(Message::Text(text.clone()));
    }
}

fn is_valid_envelope(v: Option<&Value>) -> bool {
    let Some(obj) = v.and_then(|x| x.as_object()) else {
        return false;
    };
    let v_ok = obj.get("v").and_then(|x| x.as_u64()) == Some(1);
    let iv_ok = obj
        .get("iv")
        .and_then(|x| x.as_str())
        .map(|s| s.len() >= 12 && s.len() <= 64)
        .unwrap_or(false);
    let ct_ok = obj
        .get("ct")
        .and_then(|x| x.as_str())
        .map(|s| s.len() >= 8)
        .unwrap_or(false);
    let mode_ok = matches!(
        obj.get("mode").and_then(|x| x.as_str()),
        Some("ecdh") | Some("room") | Some("pair")
    );
    v_ok && iv_ok && ct_ok && mode_ok
}

fn sync_app_running_flags(room: &mut ActiveRoom) {
    let mut running_tokens: HashSet<String> = HashSet::new();
    if let Some(procs) = room.state.get("processes").and_then(|v| v.as_array()) {
        for p in procs {
            if let Some(name) = p.get("name").and_then(|v| v.as_str()) {
                let base = name
                    .to_ascii_lowercase()
                    .trim_end_matches(".exe")
                    .trim()
                    .to_string();
                if !base.is_empty() {
                    running_tokens.insert(base);
                }
            }
            if let Some(wt) = p.get("windowTitle").and_then(|v| v.as_str()) {
                let lower = wt.to_ascii_lowercase();
                if !lower.is_empty() {
                    running_tokens.insert(lower);
                }
            }
        }
    }
    if let Some(apps) = room.state.get_mut("apps").and_then(|v| v.as_array_mut()) {
        for app in apps {
            let exe = app
                .get("executable")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_ascii_lowercase()
                .trim_end_matches(".exe")
                .trim()
                .to_string();
            let name = app
                .get("name")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_ascii_lowercase()
                .trim()
                .to_string();
            let active = (!exe.is_empty() && running_tokens.contains(&exe))
                || (name.len() >= 3
                    && running_tokens
                        .iter()
                        .any(|t| t.contains(&name) || (exe.len() >= 3 && t.contains(&exe))));
            if let Some(obj) = app.as_object_mut() {
                obj.insert("isRunning".to_string(), Value::Bool(active));
            }
        }
    }
}

async fn api_host_info(State(state): State<Arc<AppState>>) -> Json<Value> {
    let lan_ip = detect_lan_ip();
    Json(json!({
        "lanIp": lan_ip,
        "port": state.port,
        "lanOrigin": format!("http://{}:{}", lan_ip, state.port),
        "localOrigin": state.local_origin(),
        "isNativeHost": true,
        "appVersion": effective_app_version(),
        "builtinBridge": windows_host::is_supported_platform()
    }))
}

async fn api_create_room(
    State(state): State<Arc<AppState>>,
    body: Option<Json<Value>>,
) -> Json<Value> {
    let payload = body.map(|Json(v)| v);
    let preserved_pin = payload
        .as_ref()
        .and_then(|v| v.get("preservePin"))
        .and_then(|v| v.as_str())
        .map(|s| s.trim())
        .filter(|s| s.len() >= 4 && s.len() <= 12 && s.chars().all(|c| c.is_ascii_digit()))
        .map(|s| s.to_string());
    let preserved_require_pin = payload
        .as_ref()
        .and_then(|v| v.get("requirePin"))
        .and_then(|v| v.as_bool());

    let room_id = random_hex(5).to_ascii_uppercase();
    let token = random_b64url(16);
    let initial_pin = preserved_pin.unwrap_or_else(generate_six_digit_pin);
    let pin_salt = random_hex(16);
    let pin_hash = hash_pin(&initial_pin, &pin_salt);
    let now = now_ms();
    let mut security = default_security();
    if let Some(req_pin) = preserved_require_pin {
        if let Some(obj) = security.as_object_mut() {
            obj.insert("requirePin".to_string(), json!(req_pin));
        }
    }

    let cached_apps = state
        .installed_apps_cache
        .read()
        .ok()
        .filter(|v| !v.is_empty())
        .map(|v| Value::Array(v.clone()))
        .unwrap_or_else(default_apps);

    let room_state = json!({
        "roomId": room_id,
        "peers": if windows_host::is_supported_platform() { vec![windows_host::builtin_bridge_peer(now)] } else { vec![] },
        "messages": [],
        "clipboard": default_clipboard(now),
        "security": security.clone(),
        "audio": default_audio(),
        "apps": cached_apps,
        "processes": [],
        "macros": default_macros(),
        "gallery": [],
        "proximity": default_proximity(now),
        "networkControls": saved_network_controls_json(),
    });

    let room = ActiveRoom {
        room_id: room_id.clone(),
        token: token.clone(),
        pin_salt,
        pin_hash,
        pin_attempts: Vec::new(),
        pin_grants: HashMap::new(),
        created_at: now,
        last_activity_at: now,
        clients: HashMap::new(),
        state: room_state,
    };

    if let Ok(mut guard) = state.rooms.write() {
        guard.insert(room_id.clone(), room);
    }
    state.persist_rooms();

    Json(json!({
        "roomId": room_id,
        "token": token,
        "initialPin": initial_pin,
        "createdAt": now,
        "security": security,
        "lanOrigin": state.lan_origin()
    }))
}

#[derive(Deserialize)]
struct VerifyQuery {
    token: Option<String>,
    keepalive: Option<String>,
}

async fn api_verify_room(
    State(state): State<Arc<AppState>>,
    Path(room_id): Path<String>,
    Query(q): Query<VerifyQuery>,
) -> Response {
    let upper = room_id.to_ascii_uppercase();
    let provided = q.token.unwrap_or_default();
    let is_keepalive = q.keepalive.as_deref() == Some("1");
    if is_keepalive {
        let Ok(mut guard) = state.rooms.write() else {
            return (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "valid": false }))).into_response();
        };
        let Some(room) = guard.get_mut(&upper) else {
            return (StatusCode::NOT_FOUND, Json(json!({ "valid": false }))).into_response();
        };
        if !safe_eq(&room.token, &provided) {
            return (StatusCode::NOT_FOUND, Json(json!({ "valid": false }))).into_response();
        }
        let ts = now_ms();
        room.last_activity_at = ts;
        for client in room.clients.values_mut() {
            if client.role == "mobile" {
                client.last_seen_at = ts;
            }
        }
        let require_pin = room
            .state
            .get("security")
            .and_then(|s| s.get("requirePin"))
            .and_then(|b| b.as_bool())
            .unwrap_or(true);
        return Json(json!({
            "valid": true,
            "roomId": room.room_id,
            "peerCount": room.clients.len(),
            "requirePin": require_pin,
            "lanOrigin": state.lan_origin()
        }))
        .into_response();
    }
    let guard = match state.rooms.read() {
        Ok(g) => g,
        Err(_) => return (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "valid": false }))).into_response(),
    };
    let Some(room) = guard.get(&upper) else {
        return (StatusCode::NOT_FOUND, Json(json!({ "valid": false }))).into_response();
    };
    if !safe_eq(&room.token, &provided) {
        return (StatusCode::NOT_FOUND, Json(json!({ "valid": false }))).into_response();
    }
    let require_pin = room
        .state
        .get("security")
        .and_then(|s| s.get("requirePin"))
        .and_then(|b| b.as_bool())
        .unwrap_or(true);
    Json(json!({
        "valid": true,
        "roomId": room.room_id,
        "peerCount": room.clients.len(),
        "requirePin": require_pin,
        "lanOrigin": state.lan_origin()
    }))
    .into_response()
}

async fn api_peer_offline(
    State(state): State<Arc<AppState>>,
    Path(room_id): Path<String>,
    body: String,
) -> Response {
    let upper = room_id.to_ascii_uppercase();
    let parsed: Value = serde_json::from_str(&body).unwrap_or_else(|_| json!({}));
    let provided = parsed.get("token").and_then(|v| v.as_str()).unwrap_or("");
    let role = parsed.get("role").and_then(|v| v.as_str()).unwrap_or("");
    let uid = parsed
        .get("uid")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    let unlink = parsed
        .get("unlink")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);

    let mut removed = 0usize;
    if let Ok(mut guard) = state.rooms.write() {
        if let Some(room) = guard.get_mut(&upper) {
            if !safe_eq(&room.token, provided) {
                return Json(json!({ "ok": false })).into_response();
            }
            let matching_ids: Vec<String> = room
                .clients
                .iter()
                .filter(|(_, c)| {
                    let uid_match = !uid.is_empty() && !c.device_uid.is_empty() && c.device_uid == uid;
                    let role_match = uid.is_empty() && !role.is_empty() && c.role == role;
                    uid_match || role_match
                })
                .map(|(cid, _)| cid.clone())
                .collect();
            for cid in matching_ids {
                if let Some(old_client) = room.clients.remove(&cid) {
                    removed += 1;
                    let _ = old_client.tx.send(Message::Close(Some(
                        axum::extract::ws::CloseFrame {
                            code: if unlink { 4011 } else { 1001 },
                            reason: if unlink {
                                "Switched to another device".into()
                            } else {
                                "App closed".into()
                            },
                        },
                    )));
                }
            }
            if removed > 0 {
                sync_room_peers(room);
                let peers_msg = json!({
                    "type": "room:peers",
                    "peers": room.state.get("peers").cloned().unwrap_or_else(|| json!([]))
                });
                broadcast_room(room, &peers_msg, None);
            }
        }
    }

    Json(json!({ "ok": true, "removed": removed })).into_response()
}

#[derive(Deserialize)]
struct VerifyPinBody {
    #[serde(rename = "roomId")]
    room_id: Option<String>,
    token: Option<String>,
    pin: Option<String>,
}

async fn api_verify_pin(
    State(state): State<Arc<AppState>>,
    Json(body): Json<VerifyPinBody>,
) -> Response {
    let upper = body.room_id.unwrap_or_default().to_ascii_uppercase();
    let provided_token = body.token.unwrap_or_default();
    let pin = body.pin.unwrap_or_default().trim().to_string();

    let result = {
        let Ok(mut guard) = state.rooms.write() else {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "ok": false, "error": "Server error" })),
            )
                .into_response();
        };
        let Some(room) = guard.get_mut(&upper) else {
            return (
                StatusCode::NOT_FOUND,
                Json(json!({ "ok": false, "error": "Room not found or expired" })),
            )
                .into_response();
        };
        if !safe_eq(&room.token, &provided_token) {
            return (
                StatusCode::NOT_FOUND,
                Json(json!({ "ok": false, "error": "Room not found or expired" })),
            )
                .into_response();
        }

        let require_pin = room
            .state
            .get("security")
            .and_then(|s| s.get("requirePin"))
            .and_then(|b| b.as_bool())
            .unwrap_or(true);

        let now = now_ms();
        if !require_pin {
            let grant = random_b64url(16);
            room.pin_grants.insert(
                grant.clone(),
                PinGrant {
                    grant: grant.clone(),
                    expires_at: now + ROOM_TTL_MS,
                },
            );
            Ok(grant)
        } else {
            room.pin_attempts.retain(|t| now.saturating_sub(*t) < 60_000);
            if room.pin_attempts.len() >= 8 {
                Err((StatusCode::TOO_MANY_REQUESTS, "Too many attempts. Wait a minute."))
            } else {
                room.pin_attempts.push(now);
                let valid_digits = pin.len() >= 4
                    && pin.len() <= 12
                    && pin.chars().all(|c| c.is_ascii_digit());
                let candidate = if valid_digits {
                    hash_pin(&pin, &room.pin_salt)
                } else {
                    String::new()
                };
                if !valid_digits || !safe_eq(&room.pin_hash, &candidate) {
                    Err((StatusCode::FORBIDDEN, "Incorrect 6-digit password"))
                } else {
                    let grant = random_b64url(16);
                    room.pin_grants.insert(
                        grant.clone(),
                        PinGrant {
                            grant: grant.clone(),
                            expires_at: now + ROOM_TTL_MS,
                        },
                    );
                    Ok(grant)
                }
            }
        }
    };

    match result {
        Ok(grant) => {
            state.persist_rooms();
            Json(json!({ "ok": true, "pinGrant": grant })).into_response()
        }
        Err((status, msg)) => (status, Json(json!({ "ok": false, "error": msg }))).into_response(),
    }
}

#[derive(Deserialize)]
struct JoinCodeBody {
    code: Option<String>,
}

async fn api_join_code(
    State(state): State<Arc<AppState>>,
    Json(body): Json<JoinCodeBody>,
) -> Response {
    let cleaned: String = body
        .code
        .unwrap_or_default()
        .trim()
        .to_ascii_uppercase()
        .chars()
        .filter(|c| c.is_ascii_hexdigit())
        .collect();
    if cleaned.len() < 6 {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "Invalid room code" })),
        )
            .into_response();
    }
    let Ok(guard) = state.rooms.read() else {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": "Server error" })),
        )
            .into_response();
    };
    let Some(room) = guard.get(&cleaned) else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": "Room not found or expired" })),
        )
            .into_response();
    };
    let require_pin = room
        .state
        .get("security")
        .and_then(|s| s.get("requirePin"))
        .and_then(|b| b.as_bool())
        .unwrap_or(true);
    Json(json!({
        "roomId": room.room_id,
        "token": room.token,
        "requirePin": require_pin
    }))
    .into_response()
}

async fn api_releases_info() -> Json<Value> {
    Json(json!({
        "githubRepo": DEFAULT_GITHUB_REPO,
        "currentVersion": effective_app_version(),
        "windowsExeUrl": format!("https://github.com/{}/releases/latest/download/AD-Rusty-Setup.exe", DEFAULT_GITHUB_REPO),
        "androidApkUrl": format!("https://github.com/{}/releases/latest/download/AD-Rusty.apk", DEFAULT_GITHUB_REPO)
    }))
}

async fn api_updates_check() -> Response {
    let current_ver = effective_app_version();
    let api_url = format!("https://api.github.com/repos/{}/releases/latest", DEFAULT_GITHUB_REPO);
    let fallback_exe = format!(
        "https://github.com/{}/releases/latest/download/AD-Rusty-Setup.exe",
        DEFAULT_GITHUB_REPO
    );
    let fallback_apk = format!(
        "https://github.com/{}/releases/latest/download/AD-Rusty.apk",
        DEFAULT_GITHUB_REPO
    );

    let fetched = tokio::task::spawn_blocking(move || windows_host::https_get_string(&api_url))
        .await
        .ok()
        .and_then(|r| r.ok());

    if let Some(raw) = fetched {
        if let Ok(parsed) = serde_json::from_str::<Value>(&raw) {
            let tag = parsed
                .get("tag_name")
                .and_then(|v| v.as_str())
                .unwrap_or(current_ver.as_str())
                .trim_start_matches(['v', 'V'])
                .to_string();
            let raw_body = parsed
                .get("body")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let notes = raw_body
                .chars()
                .take(1600)
                .collect::<String>();
            // Prefer exact per-platform Windows asset version from release metadata so Android-only releases never trigger an infinite desktop update loop
            let win_tag = raw_body
                .find("ad-rusty-versions:")
                .and_then(|idx| raw_body[idx..].split("-->").next())
                .and_then(|meta| {
                    meta.split_whitespace()
                        .find_map(|tok| tok.strip_prefix("win="))
                        .map(|v| v.trim_start_matches(['v', 'V']).to_string())
                })
                .filter(|v| !v.is_empty())
                .unwrap_or_else(|| tag.clone());
            let published_at = parsed
                .get("published_at")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let html_url = parsed
                .get("html_url")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();

            let mut exe_url = fallback_exe.clone();
            let mut apk_url = fallback_apk.clone();
            let mut web_zip_url = format!(
                "https://github.com/{}/releases/latest/download/AD-Rusty-web.zip",
                DEFAULT_GITHUB_REPO
            );
            if let Some(assets) = parsed.get("assets").and_then(|v| v.as_array()) {
                for a in assets {
                    let name = a.get("name").and_then(|v| v.as_str()).unwrap_or("").to_ascii_lowercase();
                    let dl = a.get("browser_download_url").and_then(|v| v.as_str()).unwrap_or("");
                    if name.ends_with(".exe") && !dl.is_empty() {
                        exe_url = dl.to_string();
                    } else if name.ends_with(".apk") && !dl.is_empty() {
                        apk_url = dl.to_string();
                    } else if name.ends_with(".zip") && name.contains("web") && !dl.is_empty() {
                        web_zip_url = dl.to_string();
                    }
                }
            }

            return Json(json!({
                "ok": true,
                "currentVersion": current_ver,
                "nativeBinaryVersion": env!("CARGO_PKG_VERSION"),
                "latestVersion": win_tag,
                "releaseNotes": notes,
                "publishedAt": published_at,
                "releaseUrl": html_url,
                "windowsExeUrl": exe_url,
                "androidApkUrl": apk_url,
                "webZipUrl": web_zip_url,
                "supportsDirectInstall": windows_host::is_supported_platform()
            }))
            .into_response();
        }
    }

    Json(json!({
        "ok": false,
        "currentVersion": current_ver,
        "nativeBinaryVersion": env!("CARGO_PKG_VERSION"),
        "latestVersion": current_ver,
        "releaseNotes": "",
        "windowsExeUrl": fallback_exe,
        "androidApkUrl": fallback_apk,
        "supportsDirectInstall": windows_host::is_supported_platform(),
        "error": "Could not reach GitHub Releases"
    }))
    .into_response()
}

#[derive(Deserialize)]
struct InstallUpdateBody {
    url: Option<String>,
    #[serde(rename = "webZipUrl")]
    web_zip_url: Option<String>,
    #[serde(rename = "latestVersion")]
    latest_version: Option<String>,
    mode: Option<String>,
}

fn is_allowed_update_url(url: &str) -> bool {
    url.starts_with(&format!("https://github.com/{}/", DEFAULT_GITHUB_REPO))
        || url.starts_with("https://objects.githubusercontent.com/")
        || url.starts_with("https://release-assets.githubusercontent.com/")
}

async fn api_updates_install(
    State(state): State<Arc<AppState>>,
    Json(body): Json<InstallUpdateBody>,
) -> Response {
    let url = body.url.unwrap_or_else(|| {
        format!(
            "https://github.com/{}/releases/latest/download/AD-Rusty-Setup.exe",
            DEFAULT_GITHUB_REPO
        )
    });

    if !is_allowed_update_url(&url) {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "ok": false, "error": "Untrusted update download URL" })),
        )
            .into_response();
    }

    // Default to full native installer so Rust stream proxy, LAN host, and web assets all upgrade together cleanly
    let prefer_live_ota = body.mode.as_deref() == Some("live");
    let valid_web_zip = body
        .web_zip_url
        .as_deref()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty() && is_allowed_update_url(s))
        .map(|s| s.to_string());

    if let Ok(guard) = state.update_status.read() {
        if guard.status == "downloading" || guard.status == "installing" {
            return Json(json!({ "ok": true, "alreadyRunning": true })).into_response();
        }
    }

    let status_arc = state.update_status.clone();
    if prefer_live_ota {
        if let Some(zip_url) = valid_web_zip {
            let target_ver = body
                .latest_version
                .unwrap_or_else(effective_app_version)
                .trim()
                .trim_start_matches(['v', 'V'])
                .to_string();
            std::thread::spawn(move || {
                windows_host::download_and_apply_web_ota(zip_url, target_ver, status_arc);
            });
            return Json(json!({ "ok": true, "mode": "live" })).into_response();
        }
    }

    std::thread::spawn(move || {
        windows_host::download_and_install_update(url, status_arc);
    });

    Json(json!({ "ok": true, "mode": "native" })).into_response()
}

async fn api_updates_status(State(state): State<Arc<AppState>>) -> Json<UpdateInstallStatus> {
    let st = state
        .update_status
        .read()
        .map(|g| g.clone())
        .unwrap_or_default();
    Json(st)
}

#[derive(Deserialize, Default)]
struct UninstallBody {
    #[serde(rename = "removeData")]
    remove_data: Option<bool>,
}

async fn api_app_uninstall(body: Option<Json<UninstallBody>>) -> Response {
    let remove_data = body.and_then(|b| b.0.remove_data).unwrap_or(false);
    let result = tokio::task::spawn_blocking(move || {
        audio_bridge::stop_receiver();
        windows_host::stop_wasapi_loopback_relay();
        windows_host::restore_all_network_controls_sync();
        windows_host::uninstall_desktop_app(remove_data)
    })
    .await
    .unwrap_or_else(|_| json!({ "ok": false, "error": "Uninstall task failed" }));
    let ok = result.get("ok").and_then(|v| v.as_bool()).unwrap_or(false);
    if ok {
        std::thread::spawn(|| {
            std::thread::sleep(std::time::Duration::from_millis(550));
            std::process::exit(0);
        });
    }
    Json(result).into_response()
}

#[derive(Deserialize)]
struct WsQuery {
    room: Option<String>,
    token: Option<String>,
    #[serde(rename = "pinGrant")]
    pin_grant: Option<String>,
    role: Option<String>,
    name: Option<String>,
    brand: Option<String>,
    uid: Option<String>,
}

async fn ws_upgrade_handler(
    ws: WebSocketUpgrade,
    State(state): State<Arc<AppState>>,
    Query(params): Query<WsQuery>,
) -> Response {
    ws.max_message_size(25 * 1024 * 1024)
        .on_upgrade(move |socket| handle_ws(socket, state, params))
}

async fn handle_ws(socket: WebSocket, state: Arc<AppState>, params: WsQuery) {
    let room_id = params.room.unwrap_or_default().to_ascii_uppercase();
    let token = params.token.unwrap_or_default();
    let pin_grant = params.pin_grant.unwrap_or_default();
    let role = match params.role.as_deref() {
        Some("mobile") => "mobile".to_string(),
        Some("bridge") => "bridge".to_string(),
        _ => "pc".to_string(),
    };
    let default_name = match role.as_str() {
        "mobile" => "Android Phone",
        "bridge" => "Windows Bridge",
        _ => "Windows PC",
    };
    let raw_name = params.name.unwrap_or_default();
    let peer_name: String = if raw_name.trim().is_empty() {
        default_name.to_string()
    } else {
        raw_name.trim().chars().take(42).collect()
    };
    let raw_brand = params.brand.unwrap_or_default();
    let peer_brand: String = if raw_brand.trim().is_empty() {
        default_name.to_string()
    } else {
        raw_brand.trim().chars().take(42).collect()
    };
    let peer_uid: String = params
        .uid
        .unwrap_or_default()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
        .take(48)
        .collect::<String>()
        .to_ascii_lowercase();

    let (mut ws_tx, mut ws_rx) = socket.split();
    let (tx, mut rx) = mpsc::unbounded_channel::<Message>();

    let writer_task = tokio::spawn(async move {
        while let Some(msg) = rx.recv().await {
            if ws_tx.send(msg).await.is_err() {
                break;
            }
        }
    });

    let client_id = random_hex(6);
    let now = now_ms();

    let init_outcome: Result<(Value, Vec<Value>), (u16, &'static str)> = {
        let Ok(mut guard) = state.rooms.write() else {
            return;
        };
        if let Some(room) = guard.get_mut(&room_id) {
            if !safe_eq(&room.token, &token) {
                Err((4001, "Invalid pairing room or token"))
            } else {
            let require_pin = room
                .state
                .get("security")
                .and_then(|s| s.get("requirePin"))
                .and_then(|b| b.as_bool())
                .unwrap_or(true);
            if role == "mobile" && require_pin {
                let valid_grant = room
                    .pin_grants
                    .get_mut(&pin_grant)
                    .map(|g| {
                        if g.expires_at >= now {
                            g.expires_at = now + ROOM_TTL_MS;
                            true
                        } else {
                            false
                        }
                    })
                    .unwrap_or(false);
                if !valid_grant {
                    Err((4003, "PIN authentication required"))
                } else {
                    let peer = json!({
                        "id": client_id,
                        "deviceUid": if peer_uid.is_empty() { Value::Null } else { Value::String(peer_uid.clone()) },
                        "role": role,
                        "name": peer_name,
                        "deviceBrand": peer_brand,
                        "connectedAt": now,
                        "lastSeenAt": now
                    });
                    let evict_ids: Vec<(String, bool)> = room
                        .clients
                        .iter()
                        .filter_map(|(oid, oc)| {
                            let same_uid = !peer_uid.is_empty() && oc.device_uid == peer_uid;
                            let replace_mobile = role == "mobile" && oc.role == "mobile";
                            if same_uid || replace_mobile {
                                Some((oid.clone(), same_uid))
                            } else {
                                None
                            }
                        })
                        .collect();
                    for (oid, same_uid) in evict_ids {
                        if let Some(old_client) = room.clients.remove(&oid) {
                            let _ = old_client.tx.send(Message::Close(Some(
                                axum::extract::ws::CloseFrame {
                                    code: if same_uid { 1000 } else { 4011 },
                                    reason: if same_uid {
                                        "Superseded by fresh reconnect".into()
                                    } else {
                                        "Replaced by new device connection".into()
                                    },
                                },
                            )));
                        }
                    }
                    let existing_keys: Vec<Value> = room
                        .clients
                        .iter()
                        .filter_map(|(oid, oc)| {
                            oc.public_jwk.as_ref().map(|jwk| {
                                json!({
                                    "type": "e2ee:pubkey",
                                    "clientId": oid,
                                    "role": oc.role,
                                    "publicJwk": jwk
                                })
                            })
                        })
                        .collect();
                    room.clients.insert(
                        client_id.clone(),
                        ConnectedClient {
                            tx: tx.clone(),
                            peer,
                            role: role.clone(),
                            device_uid: peer_uid.clone(),
                            last_seen_at: now,
                            public_jwk: None,
                        },
                    );
                    room.last_activity_at = now;
                    sync_room_peers(room);
                    let pair_attached = state.attach_or_restore_pair(room);
                    let light_state = lightweight_room_state_for_sync(&room.state);
                    let init_msg = json!({
                        "type": "room:init",
                        "clientId": client_id,
                        "state": light_state
                    });
                    let peers_msg = json!({
                        "type": "room:peers",
                        "peers": room.state.get("peers").cloned().unwrap_or_else(|| json!([]))
                    });
                    broadcast_room(room, &peers_msg, Some(&client_id));
                    if pair_attached {
                        let pid = room.state.get("pairId").cloned().unwrap_or(Value::Null);
                        broadcast_room(
                            room,
                            &json!({ "type": "room:pair_synced", "pairId": pid, "state": light_state }),
                            Some(&client_id),
                        );
                    }
                    Ok((init_msg, existing_keys))
                }
            } else {
                let peer = json!({
                    "id": client_id,
                    "deviceUid": if peer_uid.is_empty() { Value::Null } else { Value::String(peer_uid.clone()) },
                    "role": role,
                    "name": peer_name,
                    "deviceBrand": peer_brand,
                    "connectedAt": now,
                    "lastSeenAt": now
                });
                let evict_ids: Vec<(String, bool)> = room
                    .clients
                    .iter()
                    .filter_map(|(oid, oc)| {
                        let same_uid = !peer_uid.is_empty() && oc.device_uid == peer_uid;
                        let replace_mobile = role == "mobile" && oc.role == "mobile";
                        if same_uid || replace_mobile {
                            Some((oid.clone(), same_uid))
                        } else {
                            None
                        }
                    })
                    .collect();
                for (oid, same_uid) in evict_ids {
                    if let Some(old_client) = room.clients.remove(&oid) {
                        let _ = old_client.tx.send(Message::Close(Some(
                            axum::extract::ws::CloseFrame {
                                code: if same_uid { 1000 } else { 4011 },
                                reason: if same_uid {
                                    "Superseded by fresh reconnect".into()
                                } else {
                                    "Replaced by new device connection".into()
                                },
                            },
                        )));
                    }
                }
                let existing_keys: Vec<Value> = room
                    .clients
                    .iter()
                    .filter_map(|(oid, oc)| {
                        oc.public_jwk.as_ref().map(|jwk| {
                            json!({
                                "type": "e2ee:pubkey",
                                "clientId": oid,
                                "role": oc.role,
                                "publicJwk": jwk
                            })
                        })
                    })
                    .collect();
                room.clients.insert(
                    client_id.clone(),
                    ConnectedClient {
                        tx: tx.clone(),
                        peer,
                        role: role.clone(),
                        device_uid: peer_uid.clone(),
                        last_seen_at: now,
                        public_jwk: None,
                    },
                );
                room.last_activity_at = now;
                sync_room_peers(room);
                let pair_attached = state.attach_or_restore_pair(room);
                let light_state = lightweight_room_state_for_sync(&room.state);
                let init_msg = json!({
                    "type": "room:init",
                    "clientId": client_id,
                    "state": light_state
                });
                let peers_msg = json!({
                    "type": "room:peers",
                    "peers": room.state.get("peers").cloned().unwrap_or_else(|| json!([]))
                });
                broadcast_room(room, &peers_msg, Some(&client_id));
                if pair_attached {
                    let pid = room.state.get("pairId").cloned().unwrap_or(Value::Null);
                    broadcast_room(
                        room,
                        &json!({ "type": "room:pair_synced", "pairId": pid, "state": light_state }),
                        Some(&client_id),
                    );
                }
                Ok((init_msg, existing_keys))
            }
            }
        } else {
            Err((4001, "Invalid pairing room or token"))
        }
    };

    match init_outcome {
        Err((code, reason)) => {
            let _ = tx.send(Message::Close(Some(axum::extract::ws::CloseFrame {
                code,
                reason: reason.into(),
            })));
            drop(tx);
            let _ = writer_task.await;
            return;
        }
        Ok((init_msg, existing_keys)) => {
            if let Ok(s) = serde_json::to_string(&init_msg) {
                let _ = tx.send(Message::Text(s));
            }
            for k in existing_keys {
                if let Ok(s) = serde_json::to_string(&k) {
                    let _ = tx.send(Message::Text(s));
                }
            }
        }
    }

    let mut explicit_disconnect = false;

    while let Some(Ok(frame)) = ws_rx.next().await {
        match frame {
            Message::Text(text) => {
                let Ok(msg) = serde_json::from_str::<Value>(&text) else {
                    continue;
                };
                let Some(msg_type) = msg.get("type").and_then(|v| v.as_str()) else {
                    continue;
                };
                let should_persist = handle_ws_message(
                    &state,
                    &room_id,
                    &client_id,
                    &role,
                    &pin_grant,
                    msg_type,
                    &msg,
                    &tx,
                    &mut explicit_disconnect,
                );
                if should_persist {
                    let st_persist = state.clone();
                    tokio::task::spawn_blocking(move || {
                        st_persist.persist_rooms();
                    });
                }
                if explicit_disconnect {
                    break;
                }
            }
            Message::Close(_) => break,
            _ => {}
        }
    }

    // Cleanup on disconnect
    if let Ok(mut guard) = state.rooms.write() {
        if let Some(room) = guard.get_mut(&room_id) {
            let removed_name = room
                .clients
                .remove(&client_id)
                .and_then(|c| c.peer.get("name").and_then(|n| n.as_str()).map(String::from))
                .unwrap_or_else(|| peer_name.clone());
            sync_room_peers(room);
            let peers_msg = json!({
                "type": "room:peers",
                "peers": room.state.get("peers").cloned().unwrap_or_else(|| json!([]))
            });
            broadcast_room(room, &peers_msg, None);

            if role == "bridge" {
                let has_bridge = room.clients.values().any(|c| c.role == "bridge");
                if !has_bridge {
                    if let Some(obj) = room.state.as_object_mut() {
                        obj.insert("processes".to_string(), json!([]));
                    }
                    if let Some(audio) = room.state.get_mut("audio").and_then(|v| v.as_object_mut())
                    {
                        audio.insert("channels".to_string(), json!([]));
                    }
                    sync_app_running_flags(room);
                    let procs = room.state.get("processes").cloned().unwrap_or_else(|| json!([]));
                    let apps = room.state.get("apps").cloned().unwrap_or_else(|| json!([]));
                    let audio = room.state.get("audio").cloned().unwrap_or_else(default_audio);
                    broadcast_room(room, &json!({ "type": "processes:updated", "processes": procs }), None);
                    broadcast_room(room, &json!({ "type": "apps:updated", "apps": apps }), None);
                    broadcast_room(room, &json!({ "type": "audio:updated", "audio": audio }), None);
                }
            } else if !explicit_disconnect {
                let mutual = room
                    .state
                    .get("security")
                    .and_then(|s| s.get("mutualDisconnect"))
                    .and_then(|b| b.as_bool())
                    .unwrap_or(false);
                let disc_on_exit = room
                    .state
                    .get("security")
                    .and_then(|s| s.get("disconnectOnExit"))
                    .and_then(|b| b.as_bool())
                    .unwrap_or(false);
                let has_other = room
                    .clients
                    .values()
                    .any(|c| c.role != role && c.role != "bridge");
                if mutual && disc_on_exit && has_other {
                    broadcast_room(
                        room,
                        &json!({ "type": "session:mutual_disconnect", "actor": removed_name }),
                        Some(&client_id),
                    );
                }
            }
        }
    }

    drop(tx);
    let _ = writer_task.await;
}

#[allow(clippy::too_many_arguments)]
fn handle_ws_message(
    state: &Arc<AppState>,
    room_id: &str,
    client_id: &str,
    role: &str,
    pin_grant: &str,
    msg_type: &str,
    msg: &Value,
    tx: &mpsc::UnboundedSender<Message>,
    explicit_disconnect: &mut bool,
) -> bool {
    if msg_type == "ping" {
        if let Ok(mut guard) = state.rooms.write() {
            if let Some(room) = guard.get_mut(room_id) {
                let ts = now_ms();
                room.last_activity_at = ts;
                if let Some(client) = room.clients.get_mut(client_id) {
                    client.last_seen_at = ts;
                }
            }
        }
        let client_ts = msg.get("clientTs").cloned();
        let pong = match client_ts {
            Some(ct) => json!({ "type": "pong", "ts": now_ms(), "clientTs": ct }),
            None => json!({ "type": "pong", "ts": now_ms() }),
        };
        if let Ok(s) = serde_json::to_string(&pong) {
            let _ = tx.send(Message::Text(s));
        }
        return false;
    }

    if let Ok(mut guard) = state.rooms.write() {
        if let Some(room) = guard.get_mut(room_id) {
            let ts = now_ms();
            if let Some(client) = room.clients.get_mut(client_id) {
                client.last_seen_at = ts;
            }
        }
    }

    let Ok(mut guard) = state.rooms.write() else {
        return false;
    };
    let Some(room) = guard.get_mut(room_id) else {
        return false;
    };

    let now = now_ms();
    room.last_activity_at = now;
    let peer_name = room
        .clients
        .get_mut(client_id)
        .map(|c| {
            if let Some(obj) = c.peer.as_object_mut() {
                obj.insert("lastSeenAt".to_string(), json!(now));
            }
            c.peer
                .get("name")
                .and_then(|n| n.as_str())
                .unwrap_or("Device")
                .to_string()
        })
        .unwrap_or_else(|| "Device".to_string());

    let mut persist = false;

    match msg_type {
        "room:sync" => {
            let sync_msg = json!({
                "type": "room:init",
                "clientId": client_id,
                "state": room.state
            });
            if let Ok(s) = serde_json::to_string(&sync_msg) {
                let _ = tx.send(Message::Text(s));
            }
        }
        "peer:rename" => {
            let next: String = msg
                .get("name")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .chars()
                .take(42)
                .collect();
            if !next.is_empty() {
                if let Some(c) = room.clients.get_mut(client_id) {
                    if let Some(obj) = c.peer.as_object_mut() {
                        obj.insert("name".to_string(), Value::String(next));
                    }
                }
                sync_room_peers(room);
                let peers = room.state.get("peers").cloned().unwrap_or_else(|| json!([]));
                broadcast_room(room, &json!({ "type": "room:peers", "peers": peers }), None);
            }
        }
        "e2ee:pubkey" => {
            if let Some(jwk) = msg.get("publicJwk") {
                if jwk.is_object() {
                    if let Some(c) = room.clients.get_mut(client_id) {
                        c.public_jwk = Some(jwk.clone());
                    }
                    broadcast_room(
                        room,
                        &json!({
                            "type": "e2ee:pubkey",
                            "clientId": client_id,
                            "role": role,
                            "publicJwk": jwk
                        }),
                        Some(client_id),
                    );
                }
            }
        }
        "security:update" => {
            if let Some(sec) = room.state.get_mut("security").and_then(|v| v.as_object_mut()) {
                if let Some(b) = msg.get("requirePin").and_then(|v| v.as_bool()) {
                    sec.insert("requirePin".to_string(), Value::Bool(b));
                }
                if let Some(b) = msg.get("disconnectOnExit").and_then(|v| v.as_bool()) {
                    sec.insert("disconnectOnExit".to_string(), Value::Bool(b));
                }
                if let Some(b) = msg.get("mutualDisconnect").and_then(|v| v.as_bool()) {
                    sec.insert("mutualDisconnect".to_string(), Value::Bool(b));
                }
                if let Some(new_pin) = msg.get("newPin").and_then(|v| v.as_str()) {
                    let trimmed = new_pin.trim();
                    if trimmed.len() >= 4
                        && trimmed.len() <= 12
                        && trimmed.chars().all(|c| c.is_ascii_digit())
                    {
                        let salt = random_hex(16);
                        room.pin_hash = hash_pin(trimmed, &salt);
                        room.pin_salt = salt;
                        room.pin_grants.clear();
                        sec.insert("pinConfigured".to_string(), Value::Bool(true));
                    }
                }
            }
            let sec = room.state.get("security").cloned().unwrap_or_else(default_security);
            broadcast_room(room, &json!({ "type": "security:updated", "security": sec }), None);
            persist = true;
        }
        "session:disconnect" => {
            *explicit_disconnect = true;
            if !pin_grant.is_empty() {
                room.pin_grants.remove(pin_grant);
            }
            broadcast_room(
                room,
                &json!({ "type": "session:mutual_disconnect", "actor": peer_name }),
                Some(client_id),
            );
            persist = true;
        }
        "chat:send" => {
            if let Some(incoming) = msg.get("message") {
                if let Some(id) = incoming.get("id").and_then(|v| v.as_str()) {
                    let id_clean: String = id.chars().take(64).collect();
                    let dup = room
                        .state
                        .get("messages")
                        .and_then(|v| v.as_array())
                        .map(|arr| arr.iter().any(|m| m.get("id").and_then(|x| x.as_str()) == Some(&id_clean)))
                        .unwrap_or(false);
                    if !dup {
                        let has_env = is_valid_envelope(incoming.get("envelope"));
                        let kind = match incoming.get("kind").and_then(|v| v.as_str()) {
                            Some("clipboard") => "clipboard",
                            Some("file") => "file",
                            _ => "message",
                        };
                        let text: String = if has_env {
                            String::new()
                        } else {
                            incoming
                                .get("text")
                                .and_then(|v| v.as_str())
                                .unwrap_or("")
                                .chars()
                                .take(8000)
                                .collect()
                        };
                        let created_at = incoming
                            .get("createdAt")
                            .and_then(|v| v.as_u64())
                            .unwrap_or(now);
                        let mut sanitized = json!({
                            "id": id_clean,
                            "senderRole": role,
                            "senderName": peer_name,
                            "text": text,
                            "createdAt": created_at,
                            "kind": kind,
                            "encrypted": has_env
                        });
                        if has_env {
                            if let Some(env) = incoming.get("envelope") {
                                sanitized["envelope"] = env.clone();
                            }
                        } else {
                            if let Some(rt) = incoming.get("replyTo") {
                                if rt.is_object() {
                                    sanitized["replyTo"] = rt.clone();
                                }
                            }
                            if let Some(att) = incoming.get("attachment") {
                                if att.is_object() {
                                    sanitized["attachment"] = att.clone();
                                }
                            }
                        }
                        if let Some(arr) = room.state.get_mut("messages").and_then(|v| v.as_array_mut()) {
                            arr.push(sanitized.clone());
                            if arr.len() > MAX_ROOM_MESSAGES {
                                let drain_n = arr.len() - MAX_ROOM_MESSAGES;
                                arr.drain(0..drain_n);
                            }
                        }
                        broadcast_room(room, &json!({ "type": "chat:message", "message": sanitized }), None);
                        if role == "mobile" {
                            let preview: String = if has_env {
                                "New encrypted message".to_string()
                            } else if !text.trim().is_empty() {
                                text.trim().chars().take(120).collect()
                            } else if let Some(att_name) = incoming
                                .get("attachment")
                                .and_then(|a| a.get("name"))
                                .and_then(|n| n.as_str())
                            {
                                format!("Sent {att_name}")
                            } else {
                                "New message".to_string()
                            };
                            push_desktop_alert_if_background(
                                state,
                                &id_clean,
                                "message",
                                if peer_name.is_empty() { "Phone" } else { &peer_name },
                                &preview,
                                "New",
                                "accent",
                                false,
                            );
                        }
                        persist = true;
                    }
                }
            }
        }
        "chat:delete_everyone" => {
            if let Some(ids_arr) = msg.get("messageIds").and_then(|v| v.as_array()) {
                let ids: Vec<String> = ids_arr
                    .iter()
                    .filter_map(|v| v.as_str().map(String::from))
                    .take(100)
                    .collect();
                if !ids.is_empty() {
                    let id_set: HashSet<&str> = ids.iter().map(|s| s.as_str()).collect();
                    if let Some(arr) = room.state.get_mut("messages").and_then(|v| v.as_array_mut()) {
                        arr.retain(|m| {
                            m.get("id")
                                .and_then(|x| x.as_str())
                                .map(|id| !id_set.contains(id))
                                .unwrap_or(true)
                        });
                    }
                    broadcast_room(
                        room,
                        &json!({ "type": "chat:deleted_everyone", "messageIds": ids, "actor": role }),
                        None,
                    );
                    persist = true;
                }
            }
        }
        "chat:toggle_star" => {
            if let Some(mid) = msg.get("messageId").and_then(|v| v.as_str()) {
                let mut next_starred: Option<bool> = None;
                if let Some(arr) = room.state.get_mut("messages").and_then(|v| v.as_array_mut()) {
                    if let Some(item) = arr
                        .iter_mut()
                        .find(|m| m.get("id").and_then(|x| x.as_str()) == Some(mid))
                        .and_then(|m| m.as_object_mut())
                    {
                        let cur = item.get("starred").and_then(|b| b.as_bool()).unwrap_or(false);
                        let target = msg.get("starred").and_then(|b| b.as_bool()).unwrap_or(!cur);
                        item.insert("starred".to_string(), Value::Bool(target));
                        next_starred = Some(target);
                    }
                }
                if let Some(starred) = next_starred {
                    broadcast_room(
                        room,
                        &json!({ "type": "chat:starred", "messageId": mid, "starred": starred }),
                        None,
                    );
                    persist = true;
                }
            }
        }
        "chat:clear" => {
            if let Some(obj) = room.state.as_object_mut() {
                obj.insert("messages".to_string(), json!([]));
            }
            broadcast_room(room, &json!({ "type": "chat:cleared" }), None);
            persist = true;
        }
        "media:start" | "media:chunk" | "media:complete" | "media:cancel" | "media:ack" | "media:retry" => {
            broadcast_room(
                room,
                &json!({
                    "type": msg_type,
                    "senderRole": role,
                    "senderName": peer_name,
                    "payload": msg.get("payload").cloned().unwrap_or(Value::Null)
                }),
                Some(client_id),
            );
        }
        "clipboard:set" => {
            let has_env = is_valid_envelope(msg.get("envelope"));
            let text: String = if has_env {
                String::new()
            } else {
                msg.get("text")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .chars()
                    .take(20000)
                    .collect()
            };
            let id: String = msg
                .get("id")
                .and_then(|v| v.as_str())
                .map(|s| s.chars().take(64).collect())
                .unwrap_or_else(|| format!("clip-{}", random_hex(4)));
            let source_role = if role == "mobile" { "mobile" } else { "pc" };
            let raw_hash: String = msg
                .get("contentHash")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .chars()
                .take(64)
                .collect();
            let content_hash = if !raw_hash.is_empty() {
                raw_hash
            } else if !text.trim().is_empty() {
                let mut h = Sha256::new();
                h.update(text.trim().as_bytes());
                hex::encode(h.finalize()).chars().take(32).collect()
            } else {
                String::new()
            };

            let mut entry = json!({
                "id": id,
                "text": text,
                "sourceRole": source_role,
                "deviceName": peer_name,
                "createdAt": now,
                "encrypted": has_env
            });
            if !content_hash.is_empty() {
                entry["contentHash"] = Value::String(content_hash.clone());
            }
            if has_env {
                if let Some(env) = msg.get("envelope") {
                    entry["envelope"] = env.clone();
                }
            }

            let text_for_win = if role == "mobile" && !has_env && !text.trim().is_empty() {
                Some(text.clone())
            } else {
                None
            };
            let live_sync_on = room
                .state
                .get("clipboard")
                .and_then(|c| c.get("liveSyncEnabled"))
                .and_then(|b| b.as_bool())
                .unwrap_or(true);
            if let Some(clip) = room.state.get_mut("clipboard").and_then(|v| v.as_object_mut()) {
                if let Some(entries) = clip.get_mut("entries").and_then(|v| v.as_array_mut()) {
                    entries.retain(|e| {
                        let e_id = e.get("id").and_then(|x| x.as_str()).unwrap_or("");
                        if e_id == id {
                            return false;
                        }
                        let same_role = e.get("sourceRole").and_then(|x| x.as_str()) == Some(source_role);
                        if same_role && !content_hash.is_empty() && e.get("contentHash").and_then(|x| x.as_str()) == Some(&content_hash) {
                            return false;
                        }
                        if same_role && !has_env && !e.get("encrypted").and_then(|x| x.as_bool()).unwrap_or(false) {
                            if e.get("text").and_then(|x| x.as_str()).unwrap_or("").trim() == text.trim() {
                                return false;
                            }
                        }
                        true
                    });
                    entries.insert(0, entry.clone());
                    if entries.len() > MAX_ROOM_CLIPBOARD {
                        entries.truncate(MAX_ROOM_CLIPBOARD);
                    }
                }
                clip.insert("text".to_string(), Value::String(text));
                clip.insert("updatedBy".to_string(), Value::String(role.to_string()));
                clip.insert("updatedAt".to_string(), json!(now));
            }
            if live_sync_on {
                if let Some(t) = text_for_win {
                    if let Ok(mut lc) = state.last_clipboard.write() {
                        *lc = t.clone();
                    }
                    let _ = windows_host::write_clipboard_text(&t);
                }
            }
            let clipboard = room.state.get("clipboard").cloned().unwrap_or_else(|| default_clipboard(now));
            broadcast_room(
                room,
                &json!({ "type": "clipboard:updated", "clipboard": clipboard, "latestEntry": entry }),
                None,
            );
            persist = true;
        }
        "clipboard:request_sync" => {
            if let Some(win_text) = windows_host::read_clipboard_text() {
                if !win_text.trim().is_empty() {
                    if let Ok(mut lc) = state.last_clipboard.write() {
                        *lc = win_text.clone();
                    }
                    if push_pc_clipboard_to_room(room, &win_text, now) {
                        persist = true;
                    }
                }
            }
            broadcast_room(
                room,
                &json!({ "type": "clipboard:request_sync", "actor": role }),
                Some(client_id),
            );
        }
        "clipboard:toggle_live" => {
            if let Some(en) = msg.get("enabled").and_then(|v| v.as_bool()) {
                if let Some(clip) = room.state.get_mut("clipboard").and_then(|v| v.as_object_mut()) {
                    clip.insert("liveSyncEnabled".to_string(), Value::Bool(en));
                }
                let clipboard = room.state.get("clipboard").cloned().unwrap_or_else(|| default_clipboard(now));
                broadcast_room(room, &json!({ "type": "clipboard:updated", "clipboard": clipboard }), None);
                persist = true;
            }
        }
        "clipboard:delete" => {
            if let Some(entry_id) = msg.get("entryId").and_then(|v| v.as_str()) {
                if let Some(entries) = room
                    .state
                    .get_mut("clipboard")
                    .and_then(|c| c.get_mut("entries"))
                    .and_then(|v| v.as_array_mut())
                {
                    entries.retain(|e| e.get("id").and_then(|x| x.as_str()) != Some(entry_id));
                }
                let clipboard = room.state.get("clipboard").cloned().unwrap_or_else(|| default_clipboard(now));
                broadcast_room(room, &json!({ "type": "clipboard:updated", "clipboard": clipboard }), None);
                persist = true;
            }
        }
        "audio:devices_sync" => {
            if role == "pc" || role == "mobile" {
                let host = if role == "mobile" { "phone" } else { "pc" };
                if let Some(incoming) = msg.get("devices").and_then(|v| v.as_array()) {
                    let cleaned: Vec<Value> = incoming
                        .iter()
                        .take(24)
                        .filter_map(|d| {
                            let id = d.get("id")?.as_str()?;
                            let name = d.get("name")?.as_str()?.trim();
                            if name.is_empty() {
                                return None;
                            }
                            let kind = if d.get("kind").and_then(|x| x.as_str()) == Some("input") {
                                "input"
                            } else {
                                "output"
                            };
                            let transport = match d.get("transport").and_then(|x| x.as_str()) {
                                Some("Bluetooth") => "Bluetooth",
                                Some("USB") => "USB",
                                Some("Analog") => "Analog",
                                Some("HDMI") => "HDMI",
                                Some("Virtual") => "Virtual",
                                _ => "Internal",
                            };
                            Some(json!({
                                "id": id.chars().take(96).collect::<String>(),
                                "name": name.chars().take(96).collect::<String>(),
                                "kind": kind,
                                "host": host,
                                "transport": transport
                            }))
                        })
                        .collect();
                    if let Some(audio) = room.state.get_mut("audio").and_then(|v| v.as_object_mut()) {
                        let mut merged: Vec<Value> = audio
                            .get("devices")
                            .and_then(|v| v.as_array())
                            .map(|arr| {
                                arr.iter()
                                    .filter(|d| d.get("host").and_then(|h| h.as_str()) != Some(host))
                                    .cloned()
                                    .collect()
                            })
                            .unwrap_or_default();
                        let first_out = cleaned
                            .iter()
                            .find(|d| d.get("kind").and_then(|k| k.as_str()) == Some("output"))
                            .and_then(|d| d.get("id").and_then(|i| i.as_str()))
                            .unwrap_or("")
                            .to_string();
                        let first_in = cleaned
                            .iter()
                            .find(|d| d.get("kind").and_then(|k| k.as_str()) == Some("input"))
                            .and_then(|d| d.get("id").and_then(|i| i.as_str()))
                            .unwrap_or("")
                            .to_string();
                        merged.extend(cleaned);
                        audio.insert("devices".to_string(), Value::Array(merged));
                        let (out_key, in_key) = if host == "pc" {
                            ("activePcOutputId", "activePcInputId")
                        } else {
                            ("activePhoneOutputId", "activePhoneInputId")
                        };
                        if audio.get(out_key).and_then(|v| v.as_str()).unwrap_or("").is_empty() {
                            audio.insert(out_key.to_string(), Value::String(first_out));
                        }
                        if audio.get(in_key).and_then(|v| v.as_str()).unwrap_or("").is_empty() {
                            audio.insert(in_key.to_string(), Value::String(first_in));
                        }
                    }
                    let audio = room.state.get("audio").cloned().unwrap_or_else(default_audio);
                    broadcast_room(room, &json!({ "type": "audio:updated", "audio": audio }), None);
                }
            }
        }
        "audio:master_update" => {
            let mut changed = serde_json::Map::new();
            let mut req_vol: Option<u64> = None;
            let mut req_muted: Option<bool> = None;
            if let Some(audio) = room.state.get_mut("audio").and_then(|v| v.as_object_mut()) {
                if let Some(vol) = msg.get("volume").and_then(|v| v.as_f64()) {
                    let clamped = vol.round().clamp(0.0, 100.0) as u64;
                    audio.insert("masterVolume".to_string(), json!(clamped));
                    changed.insert("volume".to_string(), json!(clamped));
                    req_vol = Some(clamped);
                }
                if let Some(muted) = msg.get("muted").and_then(|v| v.as_bool()) {
                    audio.insert("masterMuted".to_string(), Value::Bool(muted));
                    changed.insert("muted".to_string(), Value::Bool(muted));
                    req_muted = Some(muted);
                }
            }
            if req_vol.is_some() || req_muted.is_some() {
                LAST_AUDIO_WRITE_MS.store(now_ms(), std::sync::atomic::Ordering::Relaxed);
                std::thread::spawn(move || {
                    windows_host::set_master_volume(req_vol, req_muted);
                });
            }
            let audio = room.state.get("audio").cloned().unwrap_or_else(default_audio);
            broadcast_room(
                room,
                &json!({ "type": "audio:updated", "audio": audio, "changedMaster": Value::Object(changed) }),
                None,
            );
        }
        "audio:mic_mute" => {
            let mut next_muted = true;
            if let Some(audio) = room.state.get_mut("audio").and_then(|v| v.as_object_mut()) {
                let cur = audio.get("micMuted").and_then(|v| v.as_bool()).unwrap_or(false);
                next_muted = msg.get("muted").and_then(|v| v.as_bool()).unwrap_or(!cur);
                audio.insert("micMuted".to_string(), Value::Bool(next_muted));
            }
            std::thread::spawn(move || {
                windows_host::set_mic_mute(Some(next_muted));
            });
            let audio = room.state.get("audio").cloned().unwrap_or_else(default_audio);
            broadcast_room(room, &json!({ "type": "audio:updated", "audio": audio }), None);
        }
        "audio:bluetooth_toggle" => {
            let target_host = match msg.get("host").and_then(|v| v.as_str()) {
                Some("phone") => "phone",
                _ => "pc",
            };
            let field_key = if target_host == "phone" {
                "phoneBluetoothEnabled"
            } else {
                "pcBluetoothEnabled"
            };
            let mut next_enabled = true;
            if let Some(audio) = room.state.get_mut("audio").and_then(|v| v.as_object_mut()) {
                let cur = audio.get(field_key).and_then(|v| v.as_bool()).unwrap_or(true);
                next_enabled = msg.get("enabled").and_then(|v| v.as_bool()).unwrap_or(!cur);
                audio.insert(field_key.to_string(), Value::Bool(next_enabled));
            }
            if target_host == "pc" {
                std::thread::spawn(move || {
                    windows_host::set_bluetooth_enabled(next_enabled);
                });
            }
            let audio = room.state.get("audio").cloned().unwrap_or_else(default_audio);
            broadcast_room(
                room,
                &json!({
                    "type": "audio:updated",
                    "audio": audio,
                    "bluetoothChange": { "host": target_host, "enabled": next_enabled },
                    "actor": role
                }),
                None,
            );
        }
        "handoff:send" => {
            let raw_url = msg.get("url").and_then(|v| v.as_str()).unwrap_or("").trim();
            if raw_url.starts_with("http://") || raw_url.starts_with("https://") {
                let url = raw_url.chars().take(2048).collect::<String>();
                let src_role = if role == "mobile" { "mobile" } else { "pc" };
                let target_role = match msg.get("targetRole").and_then(|v| v.as_str()) {
                    Some("pc") => "pc",
                    Some("mobile") => "mobile",
                    _ => if src_role == "pc" { "mobile" } else { "pc" },
                };
                let kind = match msg.get("kind").and_then(|v| v.as_str()) {
                    Some(k @ ("youtube" | "maps" | "article" | "pdf" | "file" | "link")) => k,
                    _ => "link",
                };
                let title = msg
                    .get("title")
                    .and_then(|v| v.as_str())
                    .unwrap_or(&url)
                    .trim()
                    .chars()
                    .take(140)
                    .collect::<String>();
                let auto_open = msg.get("autoOpen").and_then(|v| v.as_bool()).unwrap_or(true);
                let id = msg
                    .get("id")
                    .and_then(|v| v.as_str())
                    .map(|s| s.chars().take(64).collect::<String>())
                    .unwrap_or_else(|| format!("ho-{}", now));
                let ts_sec = msg
                    .get("timestampSec")
                    .and_then(|v| v.as_f64())
                    .filter(|n| n.is_finite() && *n > 0.0)
                    .map(|n| n.round() as u64);

                let mut item = json!({
                    "id": id,
                    "url": url,
                    "title": title,
                    "kind": kind,
                    "sourceRole": src_role,
                    "targetRole": target_role,
                    "deviceName": peer_name,
                    "autoOpen": auto_open,
                    "createdAt": now
                });
                if let Some(sec) = ts_sec {
                    if let Some(obj) = item.as_object_mut() {
                        obj.insert("timestampSec".to_string(), json!(sec));
                    }
                }

                let server_opened = target_role == "pc";
                if server_opened {
                    let open_target = url.clone();
                    std::thread::spawn(move || {
                        windows_host::open_external_url(&open_target);
                    });
                }

                if let Some(state_obj) = room.state.as_object_mut() {
                    let list = state_obj
                        .entry("handoffs".to_string())
                        .or_insert_with(|| Value::Array(Vec::new()));
                    if let Some(arr) = list.as_array_mut() {
                        arr.retain(|h| h.get("id").and_then(|v| v.as_str()) != Some(&id));
                        arr.insert(0, item.clone());
                        if arr.len() > 30 {
                            arr.truncate(30);
                        }
                    }
                }
                let handoffs = room.state.get("handoffs").cloned().unwrap_or_else(|| json!([]));
                broadcast_room(
                    room,
                    &json!({ "type": "handoff:received", "item": item, "handoffs": handoffs, "serverOpened": server_opened }),
                    None,
                );
            }
        }
        "handoff:delete" => {
            if let Some(id) = msg.get("id").and_then(|v| v.as_str()) {
                if let Some(arr) = room.state.get_mut("handoffs").and_then(|v| v.as_array_mut()) {
                    arr.retain(|h| h.get("id").and_then(|x| x.as_str()) != Some(id));
                }
                let handoffs = room.state.get("handoffs").cloned().unwrap_or_else(|| json!([]));
                broadcast_room(room, &json!({ "type": "handoff:updated", "handoffs": handoffs }), None);
            }
        }
        "handoff:clear" => {
            if let Some(obj) = room.state.as_object_mut() {
                obj.insert("handoffs".to_string(), json!([]));
            }
            broadcast_room(room, &json!({ "type": "handoff:updated", "handoffs": [] }), None);
        }
        "otp:push" => {
            let raw_code = msg.get("code").and_then(|v| v.as_str()).unwrap_or("");
            let code: String = raw_code
                .chars()
                .filter(|c| c.is_ascii_alphanumeric() || *c == '-')
                .take(16)
                .collect();
            let body = msg
                .get("body")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .chars()
                .take(500)
                .collect::<String>();
            if !code.is_empty() || !body.is_empty() {
                let id = msg
                    .get("id")
                    .and_then(|v| v.as_str())
                    .map(|s| s.chars().take(64).collect::<String>())
                    .unwrap_or_else(|| format!("otp-{}", now));
                let sender = msg
                    .get("sender")
                    .and_then(|v| v.as_str())
                    .unwrap_or(&peer_name)
                    .trim()
                    .chars()
                    .take(64)
                    .collect::<String>();
                let app_name = msg
                    .get("appName")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Messages")
                    .trim()
                    .chars()
                    .take(48)
                    .collect::<String>();
                let src_role = if role == "mobile" { "mobile" } else { "pc" };
                let auto_copy = msg.get("autoCopy").and_then(|v| v.as_bool()).unwrap_or(true);
                if src_role == "mobile" && auto_copy && !code.is_empty() {
                    let clip_code = code.clone();
                    std::thread::spawn(move || {
                        windows_host::write_clipboard_text(&clip_code);
                    });
                }
                let item = json!({
                    "id": id,
                    "code": if code.is_empty() { Value::Null } else { Value::String(code.clone()) },
                    "sender": sender,
                    "appName": app_name,
                    "body": if body.is_empty() { format!("Verification code: {}", code) } else { body },
                    "sourceRole": src_role,
                    "autoCopied": auto_copy && !code.is_empty(),
                    "createdAt": now,
                    "expiresAt": if code.is_empty() { Value::Null } else { json!(now + 5 * 60 * 1000) }
                });
                if let Some(state_obj) = room.state.as_object_mut() {
                    let list = state_obj
                        .entry("otpFeed".to_string())
                        .or_insert_with(|| Value::Array(Vec::new()));
                    if let Some(arr) = list.as_array_mut() {
                        arr.retain(|o| o.get("id").and_then(|v| v.as_str()) != Some(&id));
                        arr.insert(0, item.clone());
                        if arr.len() > 40 {
                            arr.truncate(40);
                        }
                    }
                }
                let feed = room.state.get("otpFeed").cloned().unwrap_or_else(|| json!([]));
                broadcast_room(
                    room,
                    &json!({ "type": "otp:received", "item": item, "otpFeed": feed }),
                    None,
                );
            }
        }
        "otp:delete" => {
            if let Some(id) = msg.get("id").and_then(|v| v.as_str()) {
                if let Some(arr) = room.state.get_mut("otpFeed").and_then(|v| v.as_array_mut()) {
                    arr.retain(|o| o.get("id").and_then(|x| x.as_str()) != Some(id));
                }
                let feed = room.state.get("otpFeed").cloned().unwrap_or_else(|| json!([]));
                broadcast_room(room, &json!({ "type": "otp:updated", "otpFeed": feed }), None);
            }
        }
        "otp:clear" => {
            if let Some(obj) = room.state.as_object_mut() {
                obj.insert("otpFeed".to_string(), json!([]));
            }
            broadcast_room(room, &json!({ "type": "otp:updated", "otpFeed": [] }), None);
        }
        "network:device_control" => {
            let ip = msg.get("ip").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
            let mac = msg.get("mac").and_then(|v| v.as_str()).unwrap_or("").trim().to_ascii_uppercase();
            let key = if !mac.is_empty() { mac.clone() } else { ip.clone() };
            if !key.is_empty() {
                let blocked_in = msg.get("blocked").and_then(|v| v.as_bool()).unwrap_or(false);
                let pct_raw = msg.get("speedLimitPercent").and_then(|v| v.as_f64()).unwrap_or(100.0);
                let pct: u8 = if blocked_in {
                    0
                } else {
                    pct_raw.round().clamp(0.0, 100.0) as u8
                };
                let blocked = blocked_in || pct == 0;
                let entry = json!({
                    "ip": ip,
                    "mac": mac,
                    "blocked": blocked,
                    "speedLimitPercent": pct,
                    "updatedAt": now
                });
                let ip_clone = ip.clone();
                let mac_clone = mac.clone();
                std::thread::spawn(move || {
                    windows_host::apply_device_network_control(&ip_clone, &mac_clone, blocked, pct);
                });
                if let Some(state_obj) = room.state.as_object_mut() {
                    let map = state_obj
                        .entry("networkControls".to_string())
                        .or_insert_with(|| Value::Object(serde_json::Map::new()));
                    if let Some(m) = map.as_object_mut() {
                        m.insert(key, entry.clone());
                    }
                }
                let controls = room.state.get("networkControls").cloned().unwrap_or_else(|| json!({}));
                broadcast_room(
                    room,
                    &json!({ "type": "network:controls_updated", "controls": controls, "changed": entry }),
                    None,
                );
            }
        }
        "system:brightness" => {
            if let Some(br) = msg.get("brightness").and_then(|v| v.as_f64()) {
                let clamped = br.round().clamp(0.0, 100.0) as u64;
                if let Some(audio) = room.state.get_mut("audio").and_then(|v| v.as_object_mut()) {
                    audio.insert("brightness".to_string(), json!(clamped));
                }
                LAST_AUDIO_WRITE_MS.store(now_ms(), std::sync::atomic::Ordering::Relaxed);
                std::thread::spawn(move || {
                    windows_host::set_brightness(clamped);
                });
                let audio = room.state.get("audio").cloned().unwrap_or_else(default_audio);
                broadcast_room(room, &json!({ "type": "audio:updated", "audio": audio }), None);
            }
        }
        "audio:channel_update" => {
            if let Some(ch_id) = msg.get("channelId").and_then(|v| v.as_str()) {
                let mut changed = serde_json::Map::new();
                let mut req_vol: Option<u64> = None;
                let mut req_muted: Option<bool> = None;
                changed.insert("id".to_string(), Value::String(ch_id.to_string()));
                if let Some(channels) = room
                    .state
                    .get_mut("audio")
                    .and_then(|a| a.get_mut("channels"))
                    .and_then(|c| c.as_array_mut())
                {
                    if let Some(ch) = channels
                        .iter_mut()
                        .find(|c| c.get("id").and_then(|x| x.as_str()) == Some(ch_id))
                        .and_then(|c| c.as_object_mut())
                    {
                        if let Some(vol) = msg.get("volume").and_then(|v| v.as_f64()) {
                            let clamped = vol.round().clamp(0.0, 100.0) as u64;
                            ch.insert("volume".to_string(), json!(clamped));
                            changed.insert("volume".to_string(), json!(clamped));
                            req_vol = Some(clamped);
                        }
                        if let Some(muted) = msg.get("muted").and_then(|v| v.as_bool()) {
                            ch.insert("muted".to_string(), Value::Bool(muted));
                            changed.insert("muted".to_string(), Value::Bool(muted));
                            req_muted = Some(muted);
                        }
                        if let Some(solo) = msg.get("solo").and_then(|v| v.as_bool()) {
                            ch.insert("solo".to_string(), Value::Bool(solo));
                        }
                    }
                }
                if req_vol.is_some() || req_muted.is_some() {
                    let cid = ch_id.to_string();
                    std::thread::spawn(move || {
                        windows_host::set_app_channel_volume(&cid, req_vol, req_muted);
                    });
                }
                let audio = room.state.get("audio").cloned().unwrap_or_else(default_audio);
                broadcast_room(
                    room,
                    &json!({ "type": "audio:updated", "audio": audio, "changedChannel": Value::Object(changed) }),
                    None,
                );
            }
        }
        "audio:device_select" => {
            let host = msg.get("host").and_then(|v| v.as_str()).unwrap_or("");
            let kind = msg.get("kind").and_then(|v| v.as_str()).unwrap_or("");
            let dev_id = msg.get("deviceId").and_then(|v| v.as_str()).unwrap_or("");
            let found = room
                .state
                .get("audio")
                .and_then(|a| a.get("devices"))
                .and_then(|d| d.as_array())
                .and_then(|arr| {
                    arr.iter()
                        .find(|d| {
                            d.get("id").and_then(|x| x.as_str()) == Some(dev_id)
                                && d.get("host").and_then(|x| x.as_str()) == Some(host)
                                && d.get("kind").and_then(|x| x.as_str()) == Some(kind)
                        })
                        .cloned()
                });
            if let Some(valid_dev) = found {
                if host == "pc" {
                    let did = dev_id.to_string();
                    std::thread::spawn(move || {
                        windows_host::set_default_audio_device(&did);
                    });
                }
                if let Some(audio) = room.state.get_mut("audio").and_then(|v| v.as_object_mut()) {
                    let key = match (host, kind) {
                        ("pc", "output") => Some("activePcOutputId"),
                        ("pc", "input") => Some("activePcInputId"),
                        ("phone", "output") => Some("activePhoneOutputId"),
                        ("phone", "input") => Some("activePhoneInputId"),
                        _ => None,
                    };
                    if let Some(k) = key {
                        audio.insert(k.to_string(), Value::String(dev_id.to_string()));
                    }
                }
                let audio = room.state.get("audio").cloned().unwrap_or_else(default_audio);
                broadcast_room(
                    room,
                    &json!({ "type": "audio:updated", "audio": audio, "switchedDevice": valid_dev, "actor": role }),
                    None,
                );
            }
        }
        "bridge:audio_sync" => {
            if role == "bridge" {
                if let Some(audio) = room.state.get_mut("audio").and_then(|v| v.as_object_mut()) {
                    if let Some(vol) = msg.get("masterVolume").and_then(|v| v.as_f64()) {
                        audio.insert("masterVolume".to_string(), json!(vol.round().clamp(0.0, 100.0) as u64));
                    }
                    if let Some(m) = msg.get("masterMuted").and_then(|v| v.as_bool()) {
                        audio.insert("masterMuted".to_string(), Value::Bool(m));
                    }
                    if let Some(ch) = msg.get("channels").and_then(|v| v.as_array()) {
                        audio.insert("channels".to_string(), Value::Array(ch.iter().take(32).cloned().collect()));
                    }
                }
                let audio = room.state.get("audio").cloned().unwrap_or_else(default_audio);
                broadcast_room(room, &json!({ "type": "audio:updated", "audio": audio }), None);
            }
        }
        "app:toggle_pin" => {
            if let Some(app_id) = msg.get("appId").and_then(|v| v.as_str()) {
                if let Some(apps) = room.state.get_mut("apps").and_then(|v| v.as_array_mut()) {
                    if let Some(app) = apps
                        .iter_mut()
                        .find(|a| a.get("id").and_then(|x| x.as_str()) == Some(app_id))
                        .and_then(|a| a.as_object_mut())
                    {
                        let cur = app.get("pinned").and_then(|v| v.as_bool()).unwrap_or(false);
                        app.insert("pinned".to_string(), Value::Bool(!cur));
                    }
                }
                let apps = room.state.get("apps").cloned().unwrap_or_else(|| json!([]));
                broadcast_room(room, &json!({ "type": "apps:updated", "apps": apps }), None);
            }
        }
        "app:add_custom" => {
            let name: String = msg.get("name").and_then(|v| v.as_str()).unwrap_or("").trim().chars().take(64).collect();
            let exe: String = msg.get("executable").and_then(|v| v.as_str()).unwrap_or("").trim().chars().take(120).collect();
            if !name.is_empty() && !exe.is_empty() {
                let id: String = msg
                    .get("id")
                    .and_then(|v| v.as_str())
                    .map(String::from)
                    .unwrap_or_else(|| format!("app-{}", random_hex(4)));
                let cat = msg.get("category").and_then(|v| v.as_str()).unwrap_or("System");
                if let Some(apps) = room.state.get_mut("apps").and_then(|v| v.as_array_mut()) {
                    if !apps.iter().any(|a| a.get("id").and_then(|x| x.as_str()) == Some(&id)) {
                        apps.insert(
                            0,
                            json!({
                                "id": id,
                                "name": name,
                                "executable": exe,
                                "publisher": "Custom Desktop Shortcut",
                                "category": cat,
                                "pinned": true
                            }),
                        );
                    }
                }
                let apps = room.state.get("apps").cloned().unwrap_or_else(|| json!([]));
                broadcast_room(room, &json!({ "type": "apps:updated", "apps": apps }), None);
            }
        }
        "app:launch" => {
            if let Some(app_id) = msg.get("appId").and_then(|v| v.as_str()) {
                let mut launched: Option<(String, String, Option<String>)> = None;
                if let Some(apps) = room.state.get_mut("apps").and_then(|v| v.as_array_mut()) {
                    if let Some(app) = apps
                        .iter_mut()
                        .find(|a| a.get("id").and_then(|x| x.as_str()) == Some(app_id))
                        .and_then(|a| a.as_object_mut())
                    {
                        app.insert("lastLaunchedAt".to_string(), json!(now));
                        let name = app.get("name").and_then(|v| v.as_str()).unwrap_or("").to_string();
                        let exe = app.get("executable").and_then(|v| v.as_str()).unwrap_or("").to_string();
                        let aid = app.get("appId").and_then(|v| v.as_str()).map(String::from);
                        launched = Some((name, exe, aid));
                    }
                }
                if let Some((name, exe, aid)) = launched {
                    windows_host::launch_app(&exe, aid.as_deref());
                    let apps = room.state.get("apps").cloned().unwrap_or_else(|| json!([]));
                    broadcast_room(
                        room,
                        &json!({
                            "type": "app:launched",
                            "appId": app_id,
                            "appIdValue": aid,
                            "name": name,
                            "executable": exe,
                            "actor": role,
                            "apps": apps
                        }),
                        None,
                    );
                }
            }
        }
        "apps:refresh" => {
            let st_clone = state.clone();
            std::thread::spawn(move || {
                let scanned = windows_host::scan_installed_apps();
                if scanned.is_empty() {
                    return;
                }
                if let Ok(mut cache) = st_clone.installed_apps_cache.write() {
                    *cache = scanned.clone();
                }
                if let Ok(mut rooms_guard) = st_clone.rooms.write() {
                    for r in rooms_guard.values_mut() {
                        merge_installed_apps_into_room(r, &scanned);
                        let apps = r.state.get("apps").cloned().unwrap_or_else(|| json!([]));
                        broadcast_room(r, &json!({ "type": "apps:updated", "apps": apps }), None);
                    }
                }
            });
        }
        "apps:set_remote_uninstall" => {
            if role == "pc" {
                let allowed = msg.get("allowed").and_then(|v| v.as_bool()).unwrap_or(false);
                if let Some(obj) = room.state.as_object_mut() {
                    obj.insert("allowRemoteUninstall".to_string(), json!(allowed));
                }
                broadcast_room(
                    room,
                    &json!({ "type": "apps:remote_uninstall_updated", "allowed": allowed }),
                    None,
                );
            }
        }
        "app:uninstall" => {
            let allowed_remote = room
                .state
                .get("allowRemoteUninstall")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            let name = msg
                .get("name")
                .and_then(|v| v.as_str())
                .unwrap_or("App")
                .trim()
                .to_string();
            let exe = msg
                .get("executable")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            let app_id = msg
                .get("appId")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let remove_leftovers = msg
                .get("removeLeftovers")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);

            if role != "pc" && !allowed_remote {
                broadcast_room(
                    room,
                    &json!({
                        "type": "app:uninstalled",
                        "ok": false,
                        "appId": app_id,
                        "name": name,
                        "detail": "Remote uninstall is disabled on PC",
                        "actor": role
                    }),
                    None,
                );
            } else {
                let st_clone = state.clone();
                let actor_owned = role.to_string();
                let room_id_owned = room.room_id.clone();
                std::thread::spawn(move || {
                    let result = windows_host::uninstall_installed_app(&name, &exe, remove_leftovers);
                    let ok = result.get("ok").and_then(|v| v.as_bool()).unwrap_or(false);
                    let detail = result
                        .get("detail")
                        .and_then(|v| v.as_str())
                        .unwrap_or("Uninstaller finished")
                        .to_string();
                    let scanned = if ok {
                        windows_host::scan_installed_apps()
                    } else {
                        Vec::new()
                    };
                    if ok && !scanned.is_empty() {
                        if let Ok(mut cache) = st_clone.installed_apps_cache.write() {
                            *cache = scanned.clone();
                        }
                    }
                    if let Ok(mut rooms_guard) = st_clone.rooms.write() {
                        if let Some(r) = rooms_guard.get_mut(&room_id_owned) {
                            if ok && !scanned.is_empty() {
                                merge_installed_apps_into_room(r, &scanned);
                            }
                            let apps = r.state.get("apps").cloned().unwrap_or_else(|| json!([]));
                            broadcast_room(
                                r,
                                &json!({
                                    "type": "app:uninstalled",
                                    "ok": ok,
                                    "appId": app_id,
                                    "name": name,
                                    "removeLeftovers": remove_leftovers,
                                    "detail": detail,
                                    "actor": actor_owned,
                                    "apps": apps
                                }),
                                None,
                            );
                        }
                    }
                });
            }
        }
        "app:focus" => {
            let target = msg
                .get("executable")
                .or_else(|| msg.get("name"))
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            if !target.is_empty() {
                std::thread::spawn(move || {
                    windows_host::focus_app_window(&target);
                });
            }
        }
        "process:kill" => {
            if let Some(pid) = msg.get("pid").and_then(|v| v.as_u64()) {
                if pid > 4 {
                    windows_host::kill_process(pid);
                    let mut killed_name: Option<String> = None;
                    if let Some(procs) = room.state.get_mut("processes").and_then(|v| v.as_array_mut()) {
                        if let Some(pos) = procs.iter().position(|p| p.get("pid").and_then(|x| x.as_u64()) == Some(pid)) {
                            let removed = procs.remove(pos);
                            killed_name = removed
                                .get("windowTitle")
                                .or_else(|| removed.get("name"))
                                .and_then(|v| v.as_str())
                                .map(String::from);
                        }
                    }
                    if let Some(name) = killed_name {
                        sync_app_running_flags(room);
                        let procs = room.state.get("processes").cloned().unwrap_or_else(|| json!([]));
                        let apps = room.state.get("apps").cloned().unwrap_or_else(|| json!([]));
                        broadcast_room(
                            room,
                            &json!({ "type": "process:killed", "pid": pid, "name": name, "actor": role, "processes": procs }),
                            None,
                        );
                        broadcast_room(room, &json!({ "type": "apps:updated", "apps": apps }), None);
                    }
                }
            }
        }
        "bridge:processes_sync" | "process:sync" => {
            if role == "bridge" {
                if let Some(procs) = msg.get("processes").and_then(|v| v.as_array()) {
                    if let Some(obj) = room.state.as_object_mut() {
                        obj.insert("processes".to_string(), Value::Array(procs.iter().take(45).cloned().collect()));
                    }
                    sync_app_running_flags(room);
                    let procs = room.state.get("processes").cloned().unwrap_or_else(|| json!([]));
                    let apps = room.state.get("apps").cloned().unwrap_or_else(|| json!([]));
                    broadcast_room(room, &json!({ "type": "processes:updated", "processes": procs }), None);
                    broadcast_room(room, &json!({ "type": "apps:updated", "apps": apps }), None);
                }
            }
        }
        "bridge:apps_sync" => {
            if role == "bridge" {
                if let Some(apps) = msg.get("apps").and_then(|v| v.as_array()) {
                    if !apps.is_empty() {
                        if let Some(obj) = room.state.as_object_mut() {
                            obj.insert("apps".to_string(), Value::Array(apps.iter().take(90).cloned().collect()));
                        }
                        sync_app_running_flags(room);
                        let out = room.state.get("apps").cloned().unwrap_or_else(|| json!([]));
                        broadcast_room(room, &json!({ "type": "apps:updated", "apps": out }), None);
                    }
                }
            }
        }
        "macro:add" => {
            let label: String = msg.get("label").and_then(|v| v.as_str()).unwrap_or("").trim().chars().take(32).collect();
            let shortcut: String = msg.get("shortcut").and_then(|v| v.as_str()).unwrap_or("").trim().chars().take(36).collect();
            if !label.is_empty() && !shortcut.is_empty() {
                let id: String = msg.get("id").and_then(|v| v.as_str()).map(String::from).unwrap_or_else(|| format!("mac-{}", random_hex(4)));
                let cat = msg.get("category").and_then(|v| v.as_str()).unwrap_or("System");
                if let Some(macros) = room.state.get_mut("macros").and_then(|v| v.as_array_mut()) {
                    if !macros.iter().any(|m| m.get("id").and_then(|x| x.as_str()) == Some(&id)) {
                        macros.push(json!({
                            "id": id,
                            "label": label,
                            "shortcut": shortcut,
                            "category": cat,
                            "actionType": "hotkey"
                        }));
                    }
                }
                let macros = room.state.get("macros").cloned().unwrap_or_else(|| json!([]));
                broadcast_room(room, &json!({ "type": "macros:updated", "macros": macros }), None);
                persist = true;
            }
        }
        "macro:delete" => {
            if let Some(mid) = msg.get("macroId").and_then(|v| v.as_str()) {
                if let Some(macros) = room.state.get_mut("macros").and_then(|v| v.as_array_mut()) {
                    macros.retain(|m| m.get("id").and_then(|x| x.as_str()) != Some(mid));
                }
                let macros = room.state.get("macros").cloned().unwrap_or_else(|| json!([]));
                broadcast_room(room, &json!({ "type": "macros:updated", "macros": macros }), None);
                persist = true;
            }
        }
        "touchpad:event" => {
            if let Some(payload) = msg.get("payload") {
                windows_host::handle_touchpad_payload(payload);
            }
            broadcast_room(
                room,
                &json!({ "type": msg_type, "payload": msg.get("payload").cloned().unwrap_or(Value::Null), "actor": role }),
                Some(client_id),
            );
        }
        "keyboard:event" => {
            if let Some(payload) = msg.get("payload") {
                let dir = payload
                    .get("direction")
                    .and_then(|v| v.as_str())
                    .unwrap_or("to-pc");
                if dir == "to-pc" && role != "pc" {
                    windows_host::handle_keyboard_payload(payload);
                } else if dir == "to-phone" {
                    state.enqueue_phone_keyboard(room_id, payload.clone());
                }
            }
            broadcast_room(
                room,
                &json!({ "type": msg_type, "payload": msg.get("payload").cloned().unwrap_or(Value::Null), "actor": role }),
                Some(client_id),
            );
        }
        "keyboard:focus" => {
            let active = msg
                .get("active")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            broadcast_room(
                room,
                &json!({ "type": "keyboard:focus", "active": active, "actor": role }),
                Some(client_id),
            );
        }
        "mirror:control" => {
            if role != "pc" {
                if let Some(payload) = msg.get("payload") {
                    windows_host::handle_mirror_control_payload(payload);
                }
            }
            broadcast_room(
                room,
                &json!({ "type": msg_type, "payload": msg.get("payload").cloned().unwrap_or(Value::Null), "actor": role }),
                Some(client_id),
            );
        }
        "mirror:launch_scrcpy" => {
            let launched = windows_host::launch_scrcpy();
            broadcast_room(
                room,
                &json!({ "type": "mirror:launch_scrcpy", "actor": role, "launched": launched }),
                None,
            );
        }
        "audio:pcm" => {
            broadcast_room(
                room,
                &json!({
                    "type": "audio:pcm",
                    "senderRole": role,
                    "sampleRate": msg.get("sampleRate").cloned().unwrap_or_else(|| json!(48000)),
                    "channels": msg.get("channels").cloned().unwrap_or_else(|| json!(2)),
                    "pcm": msg.get("pcm").cloned().unwrap_or_else(|| json!(""))
                }),
                Some(client_id),
            );
        }
        "webrtc:signal" | "files:signal" => {
            let payload_val = msg.get("payload").cloned().unwrap_or(Value::Null);
            if role == "mobile" {
                let alert_id = format!("{msg_type}-{now}");
                if msg_type == "webrtc:signal" {
                    let channel = payload_val.get("channel").and_then(|v| v.as_str()).unwrap_or("");
                    let signal_type = payload_val
                        .get("signalType")
                        .and_then(|v| v.as_str())
                        .unwrap_or("");
                    if channel == "mirror" && signal_type == "request-screen" {
                        push_desktop_alert_if_background(
                            state,
                            &alert_id,
                            "mirror-request",
                            "Phone requested PC Screen",
                            "Accept to share your PC screen live",
                            "",
                            "accent",
                            true,
                        );
                    } else if channel == "pip" && signal_type == "request" {
                        push_desktop_alert_if_background(
                            state,
                            &alert_id,
                            "pip",
                            "Phone requested Video PiP",
                            "Accept to pick a playing tab or video",
                            "",
                            "accent",
                            true,
                        );
                    } else if channel == "mirror" && signal_type == "request" {
                        let win_name = payload_val
                            .get("appName")
                            .or_else(|| payload_val.get("windowTitle"))
                            .and_then(|v| v.as_str())
                            .unwrap_or("Desktop Window");
                        let title = format!("Stream {win_name}");
                        push_desktop_alert_if_background(
                            state,
                            &alert_id,
                            "window",
                            &title,
                            "Phone wants to view & control this window",
                            "",
                            "accent",
                            true,
                        );
                    }
                } else if msg_type == "files:signal" {
                    let action = payload_val.get("action").and_then(|v| v.as_str()).unwrap_or("");
                    if action == "access_request" {
                        let from_name = payload_val
                            .get("fromName")
                            .and_then(|v| v.as_str())
                            .unwrap_or(if peer_name.is_empty() { "Phone" } else { &peer_name });
                        let req_title = format!("{from_name} requests file access");
                        push_desktop_alert_if_background(
                            state,
                            &alert_id,
                            "files",
                            &req_title,
                            "Accept to share a PC folder or refuse",
                            "",
                            "accent",
                            true,
                        );
                    }
                }
            }
            broadcast_room(
                room,
                &json!({ "type": msg_type, "payload": payload_val }),
                Some(client_id),
            );
        }
        "gallery:add" => {
            if let Some(photo) = msg.get("photo") {
                let id = photo.get("id").and_then(|v| v.as_str()).unwrap_or("");
                let url = photo.get("url").and_then(|v| v.as_str()).unwrap_or("");
                let safe_url = url.starts_with("data:image/") || url.starts_with("/src/assets/images/");
                if !id.is_empty() && safe_url {
                    let dup = room
                        .state
                        .get("gallery")
                        .and_then(|v| v.as_array())
                        .map(|arr| arr.iter().any(|g| g.get("id").and_then(|x| x.as_str()) == Some(id)))
                        .unwrap_or(false);
                    if !dup {
                        if let Some(gallery) = room.state.get_mut("gallery").and_then(|v| v.as_array_mut()) {
                            gallery.insert(0, photo.clone());
                            if gallery.len() > MAX_ROOM_GALLERY {
                                gallery.truncate(MAX_ROOM_GALLERY);
                            }
                        }
                        let gallery = room.state.get("gallery").cloned().unwrap_or_else(|| json!([]));
                        broadcast_room(room, &json!({ "type": "gallery:updated", "gallery": gallery, "addedId": id }), None);
                    }
                }
            }
        }
        "gallery:remove" => {
            if let Some(pid) = msg.get("photoId").and_then(|v| v.as_str()) {
                if let Some(gallery) = room.state.get_mut("gallery").and_then(|v| v.as_array_mut()) {
                    gallery.retain(|g| g.get("id").and_then(|x| x.as_str()) != Some(pid));
                }
                let gallery = room.state.get("gallery").cloned().unwrap_or_else(|| json!([]));
                broadcast_room(room, &json!({ "type": "gallery:updated", "gallery": gallery }), None);
            }
        }
        "proximity:update" => {
            let mut auto_locked = false;
            if let Some(p) = room.state.get_mut("proximity").and_then(|v| v.as_object_mut()) {
                if let Some(b) = msg.get("enabled").and_then(|v| v.as_bool()) {
                    p.insert("enabled".to_string(), Value::Bool(b));
                }
                if let Some(t) = msg.get("thresholdDbm").and_then(|v| v.as_f64()) {
                    p.insert("thresholdDbm".to_string(), json!(t.clamp(-95.0, -45.0)));
                }
                if let Some(s) = msg.get("signalDbm").and_then(|v| v.as_f64()) {
                    p.insert("signalDbm".to_string(), json!(s.clamp(-99.0, -25.0)));
                }
                if let Some(d) = msg.get("autoLockDelaySec").and_then(|v| v.as_f64()) {
                    p.insert("autoLockDelaySec".to_string(), json!(d.clamp(2.0, 60.0)));
                }
                let en = p.get("enabled").and_then(|v| v.as_bool()).unwrap_or(true);
                let locked = p.get("locked").and_then(|v| v.as_bool()).unwrap_or(false);
                let sig = p.get("signalDbm").and_then(|v| v.as_f64()).unwrap_or(-46.0);
                let thr = p.get("thresholdDbm").and_then(|v| v.as_f64()).unwrap_or(-78.0);
                if en && sig <= thr && !locked {
                    p.insert("locked".to_string(), Value::Bool(true));
                    p.insert("lastChangedAt".to_string(), json!(now));
                    auto_locked = true;
                }
            }
            let prox = room.state.get("proximity").cloned().unwrap_or_else(|| default_proximity(now));
            let ev_type = if auto_locked { "proximity:locked" } else { "proximity:updated" };
            broadcast_room(room, &json!({ "type": ev_type, "proximity": prox }), None);
            persist = true;
        }
        "proximity:lock" => {
            windows_host::lock_workstation();
            if let Some(p) = room.state.get_mut("proximity").and_then(|v| v.as_object_mut()) {
                p.insert("locked".to_string(), Value::Bool(true));
                p.insert("unlockRequestPending".to_string(), Value::Bool(false));
                p.insert("lastChangedAt".to_string(), json!(now));
            }
            let prox = room.state.get("proximity").cloned().unwrap_or_else(|| default_proximity(now));
            broadcast_room(room, &json!({ "type": "proximity:locked", "proximity": prox, "actor": role }), None);
            persist = true;
        }
        "proximity:request_unlock" => {
            if let Some(p) = room.state.get_mut("proximity").and_then(|v| v.as_object_mut()) {
                p.insert("unlockRequestPending".to_string(), Value::Bool(true));
                p.insert("lastChangedAt".to_string(), json!(now));
            }
            let prox = room.state.get("proximity").cloned().unwrap_or_else(|| default_proximity(now));
            broadcast_room(room, &json!({ "type": "proximity:updated", "proximity": prox }), None);
        }
        "proximity:approve_unlock" => {
            let one_time_pw = msg
                .get("password")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            let skip_host_trigger = msg
                .get("skipHostTrigger")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            if let Some(p) = room.state.get_mut("proximity").and_then(|v| v.as_object_mut()) {
                p.insert("locked".to_string(), Value::Bool(false));
                p.insert("unlockRequestPending".to_string(), Value::Bool(false));
                let cur_sig = p.get("signalDbm").and_then(|v| v.as_f64()).unwrap_or(-48.0);
                p.insert("signalDbm".to_string(), json!(cur_sig.max(-48.0)));
                let method = match msg.get("method").and_then(|v| v.as_str()) {
                    Some("Biometric") => "Biometric",
                    Some("PIN") => "PIN",
                    _ => "Manual",
                };
                p.insert("lastUnlockMethod".to_string(), Value::String(method.to_string()));
                p.insert("lastChangedAt".to_string(), json!(now));
            }
            let prox = room.state.get("proximity").cloned().unwrap_or_else(|| default_proximity(now));
            broadcast_room(room, &json!({ "type": "proximity:unlocked", "proximity": prox, "actor": role }), None);
            if !skip_host_trigger {
                std::thread::spawn(move || {
                    let _ = windows_host::trigger_pc_unlock(one_time_pw.as_deref());
                });
            }
            persist = true;
        }
        "proximity:lock_phone" => {
            if let Some(p) = room.state.get_mut("proximity").and_then(|v| v.as_object_mut()) {
                p.insert("phoneLocked".to_string(), Value::Bool(true));
                p.insert("lastChangedAt".to_string(), json!(now));
            }
            let prox = room.state.get("proximity").cloned().unwrap_or_else(|| default_proximity(now));
            broadcast_room(room, &json!({ "type": "proximity:phone_locked", "proximity": prox, "actor": role }), None);
        }
        "proximity:unlock_phone" => {
            if let Some(p) = room.state.get_mut("proximity").and_then(|v| v.as_object_mut()) {
                p.insert("phoneLocked".to_string(), Value::Bool(false));
                p.insert("lastChangedAt".to_string(), json!(now));
            }
            let prox = room.state.get("proximity").cloned().unwrap_or_else(|| default_proximity(now));
            broadcast_room(room, &json!({ "type": "proximity:phone_unlocked", "proximity": prox, "actor": role }), None);
        }
        "device:telemetry" => {
            if let Some(tel) = msg.get("telemetry") {
                if tel.is_object() {
                    let tel_role = if role == "mobile" { "mobile" } else { "pc" };
                    let mut clean = tel.clone();
                    if let Some(obj) = clean.as_object_mut() {
                        obj.insert("role".to_string(), Value::String(tel_role.to_string()));
                        obj.insert("updatedAt".to_string(), json!(now));
                    }
                    if let Some(state_obj) = room.state.as_object_mut() {
                        let entry = state_obj
                            .entry("deviceTelemetry".to_string())
                            .or_insert_with(|| json!({}));
                        if let Some(map) = entry.as_object_mut() {
                            map.insert(tel_role.to_string(), clean.clone());
                        }
                    }
                    broadcast_room(
                        room,
                        &json!({ "type": "device:telemetry", "role": tel_role, "telemetry": clean }),
                        Some(client_id),
                    );
                }
            }
        }
        "device:control" => {
            if let Some(cmd) = msg.get("command").and_then(|v| v.as_object()) {
                let action = cmd.get("action").and_then(|v| v.as_str()).unwrap_or("");
                let allowed = matches!(
                    action,
                    "toggle_torch"
                        | "set_torch"
                        | "set_dnd"
                        | "set_ringer"
                        | "set_volume"
                        | "ring_device"
                        | "stop_ring"
                        | "lock_device"
                        | "sleep_device"
                        | "set_brightness"
                        | "toggle_wifi"
                        | "toggle_bluetooth"
                        | "toggle_airplane"
                        | "toggle_power_saver"
                        | "open_permission_settings"
                        | "request_state"
                );
                if allowed {
                    let target_role = cmd.get("targetRole").and_then(|v| v.as_str()).unwrap_or("mobile");
                    if target_role == "pc" {
                        let act = action.to_string();
                        let val = cmd.get("value").and_then(|v| v.as_u64()).map(|v| v.min(100));
                        let enabled = cmd.get("enabled").and_then(|v| v.as_bool());
                        let mode = cmd.get("mode").and_then(|v| v.as_str()).map(|s| s.to_string());
                        if matches!(act.as_str(), "set_volume" | "set_ringer" | "set_brightness") {
                            LAST_AUDIO_WRITE_MS.store(now_ms(), std::sync::atomic::Ordering::Relaxed);
                            if let Some(audio) = room.state.get_mut("audio").and_then(|v| v.as_object_mut()) {
                                match act.as_str() {
                                    "set_volume" => {
                                        if let Some(v) = val {
                                            audio.insert("masterVolume".to_string(), json!(v));
                                        }
                                        if let Some(m) = enabled {
                                            audio.insert("masterMuted".to_string(), Value::Bool(m));
                                        }
                                    }
                                    "set_ringer" => {
                                        let mute = matches!(mode.as_deref(), Some("silent"));
                                        audio.insert("masterMuted".to_string(), Value::Bool(mute));
                                    }
                                    "set_brightness" => {
                                        if let Some(b) = val {
                                            audio.insert("brightness".to_string(), json!(b));
                                        }
                                    }
                                    _ => {}
                                }
                            }
                            if let Some(tel_pc) = room
                                .state
                                .get_mut("deviceTelemetry")
                                .and_then(|t| t.get_mut("pc"))
                                .and_then(|v| v.as_object_mut())
                            {
                                match act.as_str() {
                                    "set_volume" => {
                                        if let Some(vols) = tel_pc.get_mut("volumes").and_then(|v| v.as_object_mut()) {
                                            if let Some(v) = val {
                                                vols.insert("master".to_string(), json!(v));
                                                vols.insert("media".to_string(), json!(v));
                                            }
                                            if let Some(m) = enabled {
                                                vols.insert("muted".to_string(), Value::Bool(m));
                                            }
                                        }
                                    }
                                    "set_brightness" => {
                                        if let Some(b) = val {
                                            tel_pc.insert("brightness".to_string(), json!(b));
                                        }
                                    }
                                    _ => {}
                                }
                            }
                        }
                        std::thread::spawn(move || match act.as_str() {
                            "set_volume" => {
                                windows_host::set_master_volume(val, enabled);
                            }
                            "set_ringer" => {
                                let mute = matches!(mode.as_deref(), Some("silent"));
                                windows_host::set_master_volume(None, Some(mute));
                            }
                            "set_brightness" => {
                                if let Some(b) = val {
                                    windows_host::set_brightness(b);
                                }
                            }
                            "toggle_wifi" => {
                                if let Some(en) = enabled {
                                    windows_host::set_wifi_enabled(en);
                                }
                            }
                            "toggle_bluetooth" => {
                                if let Some(en) = enabled {
                                    windows_host::set_bluetooth_enabled(en);
                                }
                            }
                            "ring_device" => {
                                windows_host::play_pc_ring_chime();
                            }
                            "stop_ring" => {
                                windows_host::stop_pc_ring_chime();
                            }
                            "lock_device" => {
                                windows_host::lock_workstation();
                            }
                            _ => {}
                        });
                    }
                    broadcast_room(
                        room,
                        &json!({
                            "type": "device:control",
                            "fromRole": role,
                            "command": cmd
                        }),
                        Some(client_id),
                    );
                }
            }
        }
        _ => {}
    }

    persist
}

fn safe_ota_file_path(rel_path: &str) -> Option<PathBuf> {
    if rel_path.contains("..") || rel_path.contains('\\') || rel_path.contains(':') {
        return None;
    }
    let mut full = windows_host::web_ota_dir();
    for seg in rel_path.split('/') {
        if seg.is_empty() || seg == "." || seg == ".." {
            continue;
        }
        full.push(seg);
    }
    Some(full)
}

async fn static_embed_handler(uri: Uri) -> Response {
    let raw = uri.path().trim_start_matches('/');
    let path = if raw.is_empty() { "index.html" } else { raw };

    // Native embedded Rust server must NEVER register a Workbox Service Worker:
    // assets are already served from memory in <1ms, and a cached SW can trap upgrades on old bundles.
    if path == "registerSW.js" {
        let js = "if('serviceWorker'in navigator){navigator.serviceWorker.getRegistrations().then(function(rs){rs.forEach(function(r){r.unregister();});}).catch(function(){});}";
        return (
            StatusCode::OK,
            [
                (header::CONTENT_TYPE, "application/javascript; charset=utf-8".to_string()),
                (header::CACHE_CONTROL, "no-cache, no-store, must-revalidate".to_string()),
            ],
            js.as_bytes().to_vec(),
        )
            .into_response();
    }
    if path == "sw.js" {
        let js = "self.addEventListener('install',function(){self.skipWaiting();});self.addEventListener('activate',function(e){e.waitUntil(caches.keys().then(function(ks){return Promise.all(ks.map(function(k){return caches.delete(k);}));}).then(function(){return self.registration.unregister();}));});";
        return (
            StatusCode::OK,
            [
                (header::CONTENT_TYPE, "application/javascript; charset=utf-8".to_string()),
                (header::CACHE_CONTROL, "no-cache, no-store, must-revalidate".to_string()),
            ],
            js.as_bytes().to_vec(),
        )
            .into_response();
    }

    // 1. Prefer live in-app OTA web bundle when it is semver-newer than compiled DistAssets
    if active_web_ota_version().is_some() {
        if let Some(candidate) = safe_ota_file_path(path) {
            if candidate.is_file() {
                if let Ok(bytes) = std::fs::read(&candidate) {
                    let mime = mime_guess::from_path(path).first_or_octet_stream().to_string();
                    let cache = if path == "index.html" || path == "sw.js" || path == "manifest.webmanifest" {
                        "no-cache, no-store, must-revalidate"
                    } else {
                        "public, max-age=31536000, immutable"
                    };
                    return (
                        StatusCode::OK,
                        [(header::CONTENT_TYPE, mime), (header::CACHE_CONTROL, cache.to_string())],
                        bytes,
                    )
                        .into_response();
                }
            }
        }
        if !path.starts_with("api/") {
            let ota_index = windows_host::web_ota_dir().join("index.html");
            if let Ok(bytes) = std::fs::read(&ota_index) {
                return (
                    StatusCode::OK,
                    [
                        (header::CONTENT_TYPE, "text/html; charset=utf-8".to_string()),
                        (header::CACHE_CONTROL, "no-cache, no-store, must-revalidate".to_string()),
                    ],
                    bytes,
                )
                    .into_response();
            }
        }
    }

    // 2. Compiled embedded assets fallback
    if let Some(content) = DistAssets::get(path) {
        let mime = mime_guess::from_path(path).first_or_octet_stream().to_string();
        let cache = if path == "index.html" || path == "sw.js" || path == "manifest.webmanifest" {
            "no-cache, no-store, must-revalidate"
        } else {
            "public, max-age=3600"
        };
        return (
            StatusCode::OK,
            [(header::CONTENT_TYPE, mime), (header::CACHE_CONTROL, cache.to_string())],
            content.data.into_owned(),
        )
            .into_response();
    }

    // SPA fallback to index.html for client-side routes (never for /api/)
    if !path.starts_with("api/") {
        if let Some(index) = DistAssets::get("index.html") {
            return (
                StatusCode::OK,
                [
                    (header::CONTENT_TYPE, "text/html; charset=utf-8".to_string()),
                    (header::CACHE_CONTROL, "no-cache, no-store, must-revalidate".to_string()),
                ],
                index.data.into_owned(),
            )
                .into_response();
        }
    }

    (StatusCode::NOT_FOUND, "Not Found").into_response()
}

pub async fn run_lan_server(
    port_tx: std::sync::mpsc::Sender<u16>,
    win_tx: std::sync::mpsc::Sender<String>,
) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let listener = match TcpListener::bind(SocketAddr::from(([0, 0, 0, 0], DEFAULT_LAN_PORT))).await
    {
        Ok(l) => l,
        Err(_) => TcpListener::bind(SocketAddr::from(([0, 0, 0, 0], 0))).await?,
    };
    let port = listener.local_addr()?.port();

    let state = Arc::new(AppState {
        port,
        rooms: RwLock::new(HashMap::new()),
        pairs: RwLock::new(HashMap::new()),
        update_status: Arc::new(RwLock::new(UpdateInstallStatus::default())),
        engine_install_status: Arc::new(RwLock::new(EngineInstallStatus::default())),
        last_clipboard: Arc::new(RwLock::new(String::new())),
        installed_apps_cache: Arc::new(RwLock::new(Vec::new())),
        win_tx,
        desktop_prefs: Arc::new(RwLock::new(DesktopIslandPrefs::default())),
        keyboard_queue: Arc::new(RwLock::new(std::collections::VecDeque::with_capacity(256))),
        keyboard_seq: std::sync::atomic::AtomicU64::new(0),
        keyboard_notify: Arc::new(tokio::sync::Notify::new()),
        metrics_history: Arc::new(RwLock::new(std::collections::VecDeque::with_capacity(64))),
        mirror_channels: Arc::new(RwLock::new(HashMap::new())),
        mirror_seq: std::sync::atomic::AtomicU64::new(0),
    });
    state.load_persisted_rooms();

    // Background built-in Windows Native Host worker (installed apps scan, live clipboard sync, live processes, instant metrics ring buffer)
    if windows_host::is_supported_platform() {
        // Lightweight pure-Win32 CPU/RAM ring buffer (ZERO PowerShell spawns; pauses when no clients connected)
        let st_metrics = state.clone();
        std::thread::spawn(move || {
            let _ = windows_host::get_system_metrics_light();
            std::thread::sleep(std::time::Duration::from_millis(400));
            loop {
                let has_clients = st_metrics
                    .rooms
                    .read()
                    .map(|g| g.values().any(|r| !r.clients.is_empty()))
                    .unwrap_or(false);
                if has_clients {
                    let sample = windows_host::get_system_metrics_light();
                    if let Ok(mut hist) = st_metrics.metrics_history.write() {
                        hist.push_back(sample);
                        while hist.len() > 45 {
                            hist.pop_front();
                        }
                    }
                    std::thread::sleep(std::time::Duration::from_millis(2500));
                } else {
                    std::thread::sleep(std::time::Duration::from_millis(5000));
                }
            }
        });

        // Safety guarantee: always clear any stale Wi-Fi cuts on fresh startup so no device stays stranded
        std::thread::spawn(|| {
            windows_host::restore_all_network_controls_sync();
        });

        // Delay installed-apps PowerShell scan by 3.5s so window + UI open at 0ms with zero startup CPU contention
        let st_apps = state.clone();
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(3500));
            let scanned = windows_host::scan_installed_apps();
            if !scanned.is_empty() {
                if let Ok(mut cache) = st_apps.installed_apps_cache.write() {
                    *cache = scanned.clone();
                }
                if let Ok(mut guard) = st_apps.rooms.write() {
                    for room in guard.values_mut() {
                        merge_installed_apps_into_room(room, &scanned);
                        let apps = room.state.get("apps").cloned().unwrap_or_else(|| json!([]));
                        broadcast_room(room, &json!({ "type": "apps:updated", "apps": apps }), None);
                    }
                }
            }
            windows_host::trim_process_working_set();
        });

        let st_bg = state.clone();
        std::thread::spawn(move || {
            let mut tick: u64 = 0;
            loop {
                std::thread::sleep(std::time::Duration::from_millis(900));
                tick = tick.wrapping_add(1);

                // 1. Live Windows Clipboard Watcher (skipped while Atomic Unicode Typing Paste is active)
                if !windows_host::is_clipboard_watch_suppressed() {
                    if let Some(current_clip) = windows_host::read_clipboard_text() {
                        let trimmed = current_clip.trim();
                        if !trimmed.is_empty() {
                            let changed = st_bg
                                .last_clipboard
                                .read()
                                .map(|prev| prev.as_str() != current_clip.as_str())
                                .unwrap_or(true);
                            if changed {
                                if let Ok(mut prev) = st_bg.last_clipboard.write() {
                                    *prev = current_clip.clone();
                                }
                                let now = now_ms();
                                let mut any_updated = false;
                                if let Ok(mut guard) = st_bg.rooms.write() {
                                    for room in guard.values_mut() {
                                        let live = room
                                            .state
                                            .get("clipboard")
                                            .and_then(|c| c.get("liveSyncEnabled"))
                                            .and_then(|b| b.as_bool())
                                            .unwrap_or(true);
                                        if live && !room.clients.is_empty() {
                                            if push_pc_clipboard_to_room(room, &current_clip, now) {
                                                any_updated = true;
                                            }
                                        }
                                    }
                                }
                                if any_updated {
                                    st_bg.persist_rooms();
                                }
                            }
                        }
                    }
                }

                // 2. Live Windows Running Processes Telemetry (every ~14s ONLY when a mobile peer is connected — 0 PowerShell spawns when idle/desktop-only!)
                if tick % 16 == 0 {
                    let has_mobile = st_bg
                        .rooms
                        .read()
                        .map(|g| {
                            g.values().any(|r| {
                                r.clients.values().any(|c| c.role == "mobile")
                            })
                        })
                        .unwrap_or(false);
                    if has_mobile {
                        let procs = windows_host::list_running_processes();
                        if !procs.is_empty() {
                            if let Ok(mut guard) = st_bg.rooms.write() {
                                for room in guard.values_mut() {
                                    if !room.clients.values().any(|c| c.role == "mobile") {
                                        continue;
                                    }
                                    let prev_procs = room
                                        .state
                                        .get("processes")
                                        .map(|v| v.to_string())
                                        .unwrap_or_default();
                                    let prev_apps = room
                                        .state
                                        .get("apps")
                                        .map(|v| v.to_string())
                                        .unwrap_or_default();
                                    if let Some(obj) = room.state.as_object_mut() {
                                        obj.insert("processes".to_string(), Value::Array(procs.clone()));
                                    }
                                    sync_app_running_flags(room);
                                    let p_val = room.state.get("processes").cloned().unwrap_or_else(|| json!([]));
                                    let a_val = room.state.get("apps").cloned().unwrap_or_else(|| json!([]));
                                    if p_val.to_string() != prev_procs {
                                        broadcast_room(room, &json!({ "type": "processes:updated", "processes": p_val }), None);
                                    }
                                    if a_val.to_string() != prev_apps {
                                        broadcast_room(room, &json!({ "type": "apps:updated", "apps": a_val }), None);
                                    }
                                }
                            }
                        }
                    }
                }

                // 3. Live Windows CoreAudio & Monitor Brightness Snapshot (1.8s when mobile paired, 4.5s desktop-only, 0 when idle)
                let (has_any_client, has_mobile_client) = st_bg
                    .rooms
                    .read()
                    .map(|g| {
                        let any = g.values().any(|r| !r.clients.is_empty());
                        let mob = g
                            .values()
                            .any(|r| r.clients.values().any(|c| c.role == "mobile"));
                        (any, mob)
                    })
                    .unwrap_or((false, false));
                let audio_due = (has_mobile_client && tick % 2 == 0) || (has_any_client && tick % 5 == 0);
                if audio_due {
                    let recently_written = now_ms().saturating_sub(
                        LAST_AUDIO_WRITE_MS.load(std::sync::atomic::Ordering::Relaxed),
                    ) < 1200;
                    if !recently_written {
                        if let Some(snap) = windows_host::get_audio_and_brightness_snapshot() {
                            if let Ok(mut guard) = st_bg.rooms.write() {
                                for room in guard.values_mut() {
                                    if room.clients.is_empty() {
                                        continue;
                                    }
                                    let prev_str = room
                                        .state
                                        .get("audio")
                                        .map(|v| v.to_string())
                                        .unwrap_or_default();
                                    if let Some(audio) = room.state.get_mut("audio").and_then(|v| v.as_object_mut()) {
                                        if let Some(mv) = snap.get("masterVolume") {
                                            audio.insert("masterVolume".to_string(), mv.clone());
                                        }
                                        if let Some(mm) = snap.get("masterMuted") {
                                            audio.insert("masterMuted".to_string(), mm.clone());
                                        }
                                        if let Some(mic) = snap.get("micMuted") {
                                            audio.insert("micMuted".to_string(), mic.clone());
                                        }
                                        if let Some(br) = snap.get("brightness") {
                                            audio.insert("brightness".to_string(), br.clone());
                                        }
                                        if let Some(out_id) = snap.get("activePcOutputId") {
                                            audio.insert("activePcOutputId".to_string(), out_id.clone());
                                        }
                                        if let Some(in_id) = snap.get("activePcInputId") {
                                            audio.insert("activePcInputId".to_string(), in_id.clone());
                                        }
                                        if let Some(chs) = snap.get("channels") {
                                            audio.insert("channels".to_string(), chs.clone());
                                        }
                                        if let Some(pc_devs) = snap.get("devices").and_then(|d| d.as_array()) {
                                            let mut merged_devs: Vec<Value> = audio
                                                .get("devices")
                                                .and_then(|d| d.as_array())
                                                .map(|arr| {
                                                    arr.iter()
                                                        .filter(|d| d.get("host").and_then(|h| h.as_str()) != Some("pc"))
                                                        .cloned()
                                                        .collect()
                                                })
                                                .unwrap_or_default();
                                            merged_devs.extend(pc_devs.iter().cloned());
                                            audio.insert("devices".to_string(), Value::Array(merged_devs));
                                        }
                                    }
                                    let next_val = room.state.get("audio").cloned().unwrap_or_else(default_audio);
                                    if next_val.to_string() != prev_str {
                                        broadcast_room(room, &json!({ "type": "audio:updated", "audio": next_val }), None);
                                    }
                                }
                            }
                        }
                    }
                }
            }
        });
    }

    let _ = port_tx.send(port);

    let cors = CorsLayer::new()
        .allow_origin(AllowOrigin::predicate(|origin: &HeaderValue, _req| {
            let s = origin.to_str().unwrap_or("");
            is_allowed_local_origin(s)
        }))
        .allow_methods([Method::GET, Method::POST, Method::DELETE, Method::OPTIONS])
        .allow_headers([header::CONTENT_TYPE, header::ACCEPT]);

async fn api_clipboard_write(Json(body): Json<Value>) -> Response {
    let text = body.get("text").and_then(|v| v.as_str()).unwrap_or("");
    if text.trim().is_empty() {
        return (StatusCode::BAD_REQUEST, Json(json!({ "ok": false }))).into_response();
    }
    let ok = windows_host::write_clipboard_text(text);
    Json(json!({ "ok": ok })).into_response()
}

async fn api_files_save_download(Json(body): Json<Value>) -> Response {
    let file_name = body
        .get("fileName")
        .or_else(|| body.get("name"))
        .and_then(|v| v.as_str())
        .unwrap_or("download.bin")
        .to_string();
    let b64 = body
        .get("base64")
        .or_else(|| body.get("dataUrl"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    if b64.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "ok": false, "error": "Missing file payload" })),
        )
            .into_response();
    }
    match tokio::task::spawn_blocking(move || windows_host::save_download_file(&file_name, &b64)).await {
        Ok(Ok(path)) => Json(json!({ "ok": true, "path": path })).into_response(),
        Ok(Err(err)) => (
            StatusCode::BAD_REQUEST,
            Json(json!({ "ok": false, "error": err })),
        )
            .into_response(),
        Err(_) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "ok": false, "error": "Save download failed" })),
        )
            .into_response(),
    }
}

async fn api_system_metrics(State(state): State<Arc<AppState>>) -> Response {
    let mut latest = tokio::task::spawn_blocking(windows_host::get_system_metrics)
        .await
        .unwrap_or_else(|_| json!({ "cpuPercent": 0, "gpuPercent": 0, "ramPercent": 0, "ramUsedGb": 0, "ramTotalGb": 0, "netKbps": 0, "sshConnections": 0 }));
    let history: Vec<Value> = state
        .metrics_history
        .read()
        .map(|h| h.iter().cloned().collect())
        .unwrap_or_default();
    if let Some(obj) = latest.as_object_mut() {
        obj.insert("history".to_string(), Value::Array(history));
    }
    Json(latest).into_response()
}

#[cfg(target_os = "windows")]
fn boost_system_drive_space() -> (u64, u64) {
    #[link(name = "kernel32")]
    extern "system" {
        fn GetDiskFreeSpaceExW(
            lpDirectoryName: *const u16,
            lpFreeBytesAvailableToCaller: *mut u64,
            lpTotalNumberOfBytes: *mut u64,
            lpTotalNumberOfFreeBytes: *mut u64,
        ) -> i32;
    }
    let root: Vec<u16> = "C:\\\0".encode_utf16().collect();
    let mut avail: u64 = 0;
    let mut total: u64 = 0;
    let mut free: u64 = 0;
    let ok = unsafe {
        GetDiskFreeSpaceExW(
            root.as_ptr(),
            &mut avail as *mut u64,
            &mut total as *mut u64,
            &mut free as *mut u64,
        )
    };
    if ok != 0 {
        (total, avail)
    } else {
        (0, 0)
    }
}

#[cfg(not(target_os = "windows"))]
fn boost_system_drive_space() -> (u64, u64) {
    (0, 0)
}

#[cfg(target_os = "windows")]
fn boost_flush_dns_and_trim_ram() -> (bool, u32) {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    const PROCESS_SET_QUOTA: u32 = 0x0100;
    const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;

    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentProcess() -> isize;
        fn OpenProcess(dwDesiredAccess: u32, bInheritHandle: i32, dwProcessId: u32) -> isize;
        fn CloseHandle(hObject: isize) -> i32;
        fn SetProcessWorkingSetSize(
            hProcess: isize,
            dwMinimumWorkingSetSize: usize,
            dwMaximumWorkingSetSize: usize,
        ) -> i32;
        fn K32EnumProcesses(
            lpidProcess: *mut u32,
            cb: u32,
            lpcbNeeded: *mut u32,
        ) -> i32;
    }

    // Deep RAM trim: safely flush idle working-set pages across accessible user processes + self
    let mut trimmed_procs: u32 = 0;
    unsafe {
        let self_proc = GetCurrentProcess();
        if SetProcessWorkingSetSize(self_proc, usize::MAX, usize::MAX) != 0 {
            trimmed_procs += 1;
        }
        let mut pids = vec![0u32; 1024];
        let mut needed: u32 = 0;
        if K32EnumProcesses(
            pids.as_mut_ptr(),
            (pids.len() * std::mem::size_of::<u32>()) as u32,
            &mut needed,
        ) != 0
        {
            let count = (needed as usize) / std::mem::size_of::<u32>();
            for &pid in pids.iter().take(count.min(pids.len())) {
                if pid <= 4 {
                    continue;
                }
                let h = OpenProcess(
                    PROCESS_SET_QUOTA | PROCESS_QUERY_LIMITED_INFORMATION,
                    0,
                    pid,
                );
                if h != 0 {
                    if SetProcessWorkingSetSize(h, usize::MAX, usize::MAX) != 0 {
                        trimmed_procs += 1;
                    }
                    let _ = CloseHandle(h);
                }
            }
        }
    }

    // Flush Windows DNS resolver cache silently
    let dns_ok = std::process::Command::new("ipconfig")
        .arg("/flushdns")
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false);

    (dns_ok, trimmed_procs)
}

#[cfg(not(target_os = "windows"))]
fn boost_flush_dns_and_trim_ram() -> (bool, u32) {
    (false, 0)
}

fn boost_walk_dir_safe(
    dir: &std::path::Path,
    depth: usize,
    max_depth: usize,
    min_age_secs: u64,
    skip_names: &[&str],
    delete_files: bool,
    budget: &mut usize,
) -> (u64, u64) {
    if depth > max_depth || *budget == 0 {
        return (0, 0);
    }
    let meta = match std::fs::symlink_metadata(dir) {
        Ok(m) => m,
        Err(_) => return (0, 0),
    };
    if meta.file_type().is_symlink() || !meta.is_dir() {
        return (0, 0);
    }
    let entries = match std::fs::read_dir(dir) {
        Ok(e) => e,
        Err(_) => return (0, 0),
    };

    let now = SystemTime::now();
    let min_age = std::time::Duration::from_secs(min_age_secs);
    let mut total_bytes: u64 = 0;
    let mut total_files: u64 = 0;

    for entry in entries.flatten() {
        if *budget == 0 {
            break;
        }
        *budget = budget.saturating_sub(1);
        let path = entry.path();
        let file_name = entry.file_name();
        let name_str = file_name.to_string_lossy();
        if skip_names
            .iter()
            .any(|s| name_str.eq_ignore_ascii_case(s))
        {
            continue;
        }
        let Ok(st) = std::fs::symlink_metadata(&path) else {
            continue;
        };
        if st.file_type().is_symlink() {
            continue;
        }
        if st.is_dir() {
            let (b, f) = boost_walk_dir_safe(
                &path,
                depth + 1,
                max_depth,
                min_age_secs,
                skip_names,
                delete_files,
                budget,
            );
            total_bytes = total_bytes.saturating_add(b);
            total_files = total_files.saturating_add(f);
            if delete_files {
                let _ = std::fs::remove_dir(&path);
            }
        } else if st.is_file() {
            if min_age_secs > 0 {
                if let Ok(modified) = st.modified() {
                    if let Ok(elapsed) = now.duration_since(modified) {
                        if elapsed < min_age {
                            continue;
                        }
                    }
                }
            }
            let size = st.len();
            if delete_files {
                if std::fs::remove_file(&path).is_ok() {
                    total_bytes = total_bytes.saturating_add(size);
                    total_files = total_files.saturating_add(1);
                }
            } else {
                total_bytes = total_bytes.saturating_add(size);
                total_files = total_files.saturating_add(1);
            }
        }
    }
    (total_bytes, total_files)
}

fn boost_scan_or_clean_app_cache(delete_files: bool) -> (u64, u64) {
    let mut total_bytes: u64 = 0;
    let mut total_files: u64 = 0;

    // 1. AD Rusty media relay temp dir
    let media_dir = std::env::temp_dir().join("ad-rusty-media");
    let mut budget = 1500usize;
    let (mb, mf) = boost_walk_dir_safe(&media_dir, 0, 2, 15, &[], delete_files, &mut budget);
    total_bytes = total_bytes.saturating_add(mb);
    total_files = total_files.saturating_add(mf);

    // 2. Old AD Rusty installer/update leftovers directly inside %TEMP%
    let tmp = std::env::temp_dir();
    if let Ok(entries) = std::fs::read_dir(&tmp) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            let lower = name.to_ascii_lowercase();
            let is_updater_leftover = lower.starts_with("ad-rusty-setup")
                || lower.starts_with("ad-rusty-web-")
                || lower.starts_with("ad-rusty-update")
                || lower.starts_with("ad-lite-");
            if !is_updater_leftover {
                continue;
            }
            let path = entry.path();
            let Ok(st) = std::fs::symlink_metadata(&path) else {
                continue;
            };
            if st.file_type().is_symlink() || !st.is_file() {
                continue;
            }
            let size = st.len();
            if delete_files {
                if std::fs::remove_file(&path).is_ok() {
                    total_bytes = total_bytes.saturating_add(size);
                    total_files = total_files.saturating_add(1);
                }
            } else {
                total_bytes = total_bytes.saturating_add(size);
                total_files = total_files.saturating_add(1);
            }
        }
    }

    (total_bytes, total_files)
}

fn boost_scan_or_clean_temp_files(delete_files: bool) -> (u64, u64) {
    let mut total_bytes: u64 = 0;
    let mut total_files: u64 = 0;
    let tmp = std::env::temp_dir();
    let mut budget = 8000usize;
    let (b1, f1) = boost_walk_dir_safe(
        &tmp,
        0,
        4,
        45,
        &["ad-rusty-media", "ad-rusty-web-ota"],
        delete_files,
        &mut budget,
    );
    total_bytes = total_bytes.saturating_add(b1);
    total_files = total_files.saturating_add(f1);

    if let Ok(windir) = std::env::var("WINDIR") {
        let win_root = PathBuf::from(windir);
        let win_temp = win_root.join("Temp");
        if win_temp != tmp {
            let mut win_budget = 3000usize;
            let (b2, f2) =
                boost_walk_dir_safe(&win_temp, 0, 3, 90, &[], delete_files, &mut win_budget);
            total_bytes = total_bytes.saturating_add(b2);
            total_files = total_files.saturating_add(f2);
        }
        let wu_download = win_root.join("SoftwareDistribution").join("Download");
        if wu_download.exists() {
            let mut wu_budget = 2500usize;
            let (b3, f3) =
                boost_walk_dir_safe(&wu_download, 0, 3, 600, &[], delete_files, &mut wu_budget);
            total_bytes = total_bytes.saturating_add(b3);
            total_files = total_files.saturating_add(f3);
        }
    }

    (total_bytes, total_files)
}

fn boost_scan_or_clean_system_junk(delete_files: bool) -> (u64, u64) {
    let mut total_bytes: u64 = 0;
    let mut total_files: u64 = 0;
    if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
        let base = PathBuf::from(local_app_data);
        let safe_dirs = [
            base.join("CrashDumps"),
            base.join("D3DSCache"),
            base.join("NVIDIA").join("DXCache"),
            base.join("NVIDIA").join("GLCache"),
            base.join("AMD").join("DxCache"),
            base.join("AMD").join("GLCache"),
            base.join("Intel").join("ShaderCache"),
            base.join("Microsoft").join("Windows").join("INetCache").join("IE"),
            base.join("Microsoft").join("Windows").join("WER").join("ReportArchive"),
            base.join("Microsoft").join("Windows").join("WER").join("ReportQueue"),
            base.join("Google").join("Chrome").join("User Data").join("Default").join("Cache").join("Cache_Data"),
            base.join("Google").join("Chrome").join("User Data").join("Default").join("Code Cache"),
            base.join("Google").join("Chrome").join("User Data").join("Default").join("GPUCache"),
            base.join("Microsoft").join("Edge").join("User Data").join("Default").join("Cache").join("Cache_Data"),
            base.join("Microsoft").join("Edge").join("User Data").join("Default").join("Code Cache"),
            base.join("Microsoft").join("Edge").join("User Data").join("Default").join("GPUCache"),
            base.join("BraveSoftware").join("Brave-Browser").join("User Data").join("Default").join("Cache").join("Cache_Data"),
            base.join("BraveSoftware").join("Brave-Browser").join("User Data").join("Default").join("Code Cache"),
        ];
        for dir in safe_dirs {
            if !dir.exists() {
                continue;
            }
            let mut budget = 3200usize;
            let (b, f) = boost_walk_dir_safe(&dir, 0, 4, 20, &[], delete_files, &mut budget);
            total_bytes = total_bytes.saturating_add(b);
            total_files = total_files.saturating_add(f);
        }
    }
    if let Ok(app_data) = std::env::var("APPDATA") {
        let roaming = PathBuf::from(app_data);
        let roaming_caches = [
            roaming.join("discord").join("Cache").join("Cache_Data"),
            roaming.join("discord").join("Code Cache"),
            roaming.join("discord").join("GPUCache"),
            roaming.join("Code").join("Cache").join("Cache_Data"),
            roaming.join("Code").join("CachedData"),
            roaming.join("Code").join("GPUCache"),
        ];
        for dir in roaming_caches {
            if !dir.exists() {
                continue;
            }
            let mut budget = 2400usize;
            let (b, f) = boost_walk_dir_safe(&dir, 0, 4, 20, &[], delete_files, &mut budget);
            total_bytes = total_bytes.saturating_add(b);
            total_files = total_files.saturating_add(f);
        }
    }
    (total_bytes, total_files)
}

async fn api_device_telemetry() -> Response {
    let result = tokio::task::spawn_blocking(windows_host::get_pc_device_telemetry)
        .await
        .unwrap_or_else(|_| json!({ "role": "pc", "deviceName": "Windows PC" }));
    Json(result).into_response()
}

async fn api_device_control(Json(body): Json<Value>) -> Response {
    let action = body
        .get("action")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let val = body.get("value").and_then(|v| v.as_u64()).map(|v| v.min(100));
    let enabled = body.get("enabled").and_then(|v| v.as_bool());
    let mode = body.get("mode").and_then(|v| v.as_str()).map(|s| s.to_string());

    if matches!(action.as_str(), "set_volume" | "set_ringer" | "set_brightness") {
        LAST_AUDIO_WRITE_MS.store(now_ms(), std::sync::atomic::Ordering::Relaxed);
    }

    let result = tokio::task::spawn_blocking(move || {
        match action.as_str() {
            "set_volume" => windows_host::set_master_volume(val, enabled),
            "set_ringer" => {
                let mute = matches!(mode.as_deref(), Some("silent"));
                windows_host::set_master_volume(None, Some(mute));
            }
            "set_brightness" => {
                if let Some(b) = val {
                    windows_host::set_brightness(b);
                }
            }
            "ring_device" => windows_host::play_pc_ring_chime(),
            "stop_ring" => windows_host::stop_pc_ring_chime(),
            "lock_device" => windows_host::lock_workstation(),
            _ => {}
        }
        windows_host::get_pc_device_telemetry()
    })
    .await
    .unwrap_or_else(|_| json!({ "ok": false }));

    Json(result).into_response()
}

async fn api_boost_scan() -> Response {
    let result = tokio::task::spawn_blocking(|| {
        let metrics = windows_host::get_system_metrics();
        let cpu_pct = metrics.get("cpuPercent").and_then(|v| v.as_f64()).unwrap_or(0.0);
        let ram_pct = metrics.get("ramPercent").and_then(|v| v.as_f64()).unwrap_or(0.0).round() as u64;
        let ram_used_mb = (metrics.get("ramUsedGb").and_then(|v| v.as_f64()).unwrap_or(0.0) * 1024.0).round() as u64;
        let ram_total_mb = (metrics.get("ramTotalGb").and_then(|v| v.as_f64()).unwrap_or(0.0) * 1024.0).round() as u64;
        let (storage_total, storage_free) = boost_system_drive_space();

        let (app_bytes, app_files) = boost_scan_or_clean_app_cache(false);
        let (temp_bytes, temp_files) = boost_scan_or_clean_temp_files(false);
        let (sys_bytes, sys_files) = boost_scan_or_clean_system_junk(false);

        json!({
            "platform": "windows-desktop",
            "cpuPercent": cpu_pct,
            "ramPercent": ram_pct,
            "ramUsedMb": ram_used_mb,
            "ramTotalMb": ram_total_mb,
            "storageTotalBytes": storage_total,
            "storageFreeBytes": storage_free,
            "categories": [
                {
                    "id": "app_cache",
                    "bytes": app_bytes,
                    "files": app_files,
                    "available": true,
                    "detail": "AD Rusty media transfers & old update installers"
                },
                {
                    "id": "temp_files",
                    "bytes": temp_bytes,
                    "files": temp_files,
                    "available": true,
                    "detail": "Windows %TEMP% & stale temporary files"
                },
                {
                    "id": "system_junk",
                    "bytes": sys_bytes,
                    "files": sys_files,
                    "available": true,
                    "detail": "Shader cache, crash dumps & IE/Web cache"
                },
                {
                    "id": "ram_network",
                    "bytes": 0,
                    "files": 1,
                    "available": true,
                    "detail": "DNS resolver cache flush & RAM working-set trim"
                }
            ]
        })
    })
    .await
    .unwrap_or_else(|_| json!({ "platform": "windows-desktop", "categories": [] }));

    Json(result).into_response()
}

async fn api_boost_clean(Json(body): Json<Value>) -> Response {
    let selected: HashSet<String> = body
        .get("categories")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str().map(|s| s.to_string()))
                .collect()
        })
        .unwrap_or_else(|| {
            ["app_cache", "temp_files", "system_junk", "ram_network"]
                .iter()
                .map(|s| s.to_string())
                .collect()
        });

    let result = tokio::task::spawn_blocking(move || {
        let before = windows_host::get_system_metrics();
        let ram_before_pct = before.get("ramPercent").and_then(|v| v.as_f64()).unwrap_or(0.0).round() as u64;
        let ram_before_used_mb =
            (before.get("ramUsedGb").and_then(|v| v.as_f64()).unwrap_or(0.0) * 1024.0).round() as i64;

        let mut total_freed: u64 = 0;
        let mut total_removed: u64 = 0;
        let mut dns_flushed = false;
        let mut results: Vec<Value> = Vec::new();

        if selected.contains("app_cache") {
            let (b, f) = boost_scan_or_clean_app_cache(true);
            total_freed = total_freed.saturating_add(b);
            total_removed = total_removed.saturating_add(f);
            results.push(json!({ "id": "app_cache", "freedBytes": b, "removedFiles": f }));
        }
        if selected.contains("temp_files") {
            let (b, f) = boost_scan_or_clean_temp_files(true);
            total_freed = total_freed.saturating_add(b);
            total_removed = total_removed.saturating_add(f);
            results.push(json!({ "id": "temp_files", "freedBytes": b, "removedFiles": f }));
        }
        if selected.contains("system_junk") {
            let (b, f) = boost_scan_or_clean_system_junk(true);
            total_freed = total_freed.saturating_add(b);
            total_removed = total_removed.saturating_add(f);
            results.push(json!({ "id": "system_junk", "freedBytes": b, "removedFiles": f }));
        }
        if selected.contains("ram_network") {
            let (flushed, trimmed_procs) = boost_flush_dns_and_trim_ram();
            dns_flushed = flushed;
            let note = if trimmed_procs > 1 && flushed {
                format!("Trimmed {} processes & flushed DNS", trimmed_procs)
            } else if trimmed_procs > 1 {
                format!("Trimmed {} processes RAM", trimmed_procs)
            } else if flushed {
                "DNS flushed & memory trimmed".to_string()
            } else {
                "Memory trimmed".to_string()
            };
            results.push(json!({
                "id": "ram_network",
                "freedBytes": 0,
                "removedFiles": trimmed_procs.max(if flushed { 1 } else { 0 }),
                "note": note
            }));
        }

        let after = windows_host::get_system_metrics();
        let ram_after_pct = after.get("ramPercent").and_then(|v| v.as_f64()).unwrap_or(0.0).round() as u64;
        let ram_after_used_mb =
            (after.get("ramUsedGb").and_then(|v| v.as_f64()).unwrap_or(0.0) * 1024.0).round() as i64;
        let ram_total_mb =
            (after.get("ramTotalGb").and_then(|v| v.as_f64()).unwrap_or(0.0) * 1024.0).round() as u64;
        let ram_freed_mb = (ram_before_used_mb - ram_after_used_mb).max(0) as u64;
        let (_storage_total, storage_free) = boost_system_drive_space();

        json!({
            "ok": true,
            "platform": "windows-desktop",
            "freedBytes": total_freed,
            "removedFiles": total_removed,
            "dnsFlushed": dns_flushed,
            "ramBeforePercent": ram_before_pct,
            "ramAfterPercent": ram_after_pct,
            "ramFreedMb": ram_freed_mb,
            "ramUsedMb": ram_after_used_mb.max(0) as u64,
            "ramTotalMb": ram_total_mb,
            "storageFreeBytes": storage_free,
            "results": results
        })
    })
    .await
    .unwrap_or_else(|_| json!({ "ok": false, "error": "Boost task failed" }));

    Json(result).into_response()
}

async fn api_network_scan(ConnectInfo(addr): ConnectInfo<SocketAddr>) -> Response {
    let mut result = tokio::task::spawn_blocking(windows_host::scan_wifi_network)
        .await
        .unwrap_or_else(|_| json!({ "ssid": "", "interfaceName": "", "localIp": "", "gatewayIp": "", "devices": [] }));
    if let Some(obj) = result.as_object_mut() {
        obj.insert("callerIp".to_string(), json!(addr.ip().to_string()));
    }
    Json(result).into_response()
}

async fn api_network_speedtest_download() -> Response {
    let payload = vec![0x55u8; 4 * 1024 * 1024];
    (
        [
            (header::CONTENT_TYPE, "application/octet-stream"),
            (header::CACHE_CONTROL, "no-store"),
        ],
        payload,
    )
        .into_response()
}

async fn api_network_speedtest_upload(_body: axum::body::Bytes) -> Response {
    Json(json!({ "ok": true })).into_response()
}

async fn api_network_device_control(
    State(state): State<Arc<AppState>>,
    Json(body): Json<Value>,
) -> Response {
    let ip = body.get("ip").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
    let mac = body
        .get("mac")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_ascii_uppercase()
        .replace('-', ":");
    if ip.is_empty() && mac.is_empty() {
        return (StatusCode::BAD_REQUEST, Json(json!({ "ok": false }))).into_response();
    }
    let blocked_in = body.get("blocked").and_then(|v| v.as_bool()).unwrap_or(false);
    let pct_raw = body.get("speedLimitPercent").and_then(|v| v.as_f64()).unwrap_or(100.0);
    let pct: u8 = if blocked_in { 0 } else { pct_raw.round().clamp(0.0, 100.0) as u8 };
    let blocked = blocked_in || pct == 0;

    let key = if !mac.is_empty() { mac.clone() } else { ip.clone() };
    let entry = json!({
        "ip": ip,
        "mac": mac,
        "blocked": blocked,
        "speedLimitPercent": pct,
        "updatedAt": now_ms()
    });
    if let Ok(mut guard) = state.rooms.write() {
        for room in guard.values_mut() {
            if let Some(state_obj) = room.state.as_object_mut() {
                let map = state_obj
                    .entry("networkControls".to_string())
                    .or_insert_with(|| Value::Object(serde_json::Map::new()));
                if let Some(m) = map.as_object_mut() {
                    m.insert(key.clone(), entry.clone());
                }
            }
            let controls = room
                .state
                .get("networkControls")
                .cloned()
                .unwrap_or_else(|| json!({}));
            broadcast_room(
                room,
                &json!({ "type": "network:controls_updated", "controls": controls, "changed": entry }),
                None,
            );
        }
    }

    let res = tokio::task::spawn_blocking(move || {
        windows_host::apply_device_network_control(&ip, &mac, blocked, pct)
    })
    .await
    .unwrap_or_else(|_| json!({ "ok": true, "enforced": "synced" }));
    Json(res).into_response()
}

async fn api_network_restore_all(State(state): State<Arc<AppState>>) -> Response {
    if let Ok(mut guard) = state.rooms.write() {
        for room in guard.values_mut() {
            if let Some(state_obj) = room.state.as_object_mut() {
                state_obj.insert(
                    "networkControls".to_string(),
                    Value::Object(serde_json::Map::new()),
                );
            }
            broadcast_room(
                room,
                &json!({ "type": "network:controls_updated", "controls": {} }),
                None,
            );
        }
    }
    let _ = tokio::task::spawn_blocking(windows_host::restore_all_network_controls_sync).await;
    Json(json!({ "ok": true })).into_response()
}

async fn api_system_startup_get() -> Response {
    let enabled = tokio::task::spawn_blocking(windows_host::get_startup_tray_enabled)
        .await
        .unwrap_or(false);
    Json(json!({
        "supported": windows_host::is_supported_platform(),
        "startInTray": enabled
    }))
    .into_response()
}

async fn api_system_startup_set(Json(body): Json<Value>) -> Response {
    let want = body.get("startInTray").and_then(|v| v.as_bool()).unwrap_or(false);
    let ok = tokio::task::spawn_blocking(move || windows_host::set_startup_tray_enabled(want))
        .await
        .unwrap_or(false);
    let current = tokio::task::spawn_blocking(windows_host::get_startup_tray_enabled)
        .await
        .unwrap_or(want);
    Json(json!({
        "ok": ok,
        "supported": windows_host::is_supported_platform(),
        "startInTray": current
    }))
    .into_response()
}

async fn api_network_install_engine(State(state): State<Arc<AppState>>) -> Response {
    if windows_host::is_npcap_present() {
        if let Ok(mut guard) = state.engine_install_status.write() {
            guard.status = "ready".to_string();
            guard.message = "Wi-Fi Cut Engine active".to_string();
            guard.npcap_available = true;
        }
        return Json(json!({
            "ok": true,
            "status": "ready",
            "npcapAvailable": true
        }))
        .into_response();
    }
    let already_running = state
        .engine_install_status
        .read()
        .map(|s| s.status == "installing")
        .unwrap_or(false);
    if already_running {
        return Json(json!({
            "ok": true,
            "alreadyRunning": true,
            "status": "installing"
        }))
        .into_response();
    }
    let status_arc = state.engine_install_status.clone();
    if let Ok(mut guard) = status_arc.write() {
        guard.status = "installing".to_string();
        guard.message = "Starting Wi-Fi Cut Engine setup...".to_string();
        guard.npcap_available = false;
    }
    std::thread::spawn(move || {
        windows_host::install_npcap_engine(status_arc);
    });
    Json(json!({
        "ok": true,
        "status": "installing"
    }))
    .into_response()
}

async fn api_network_engine_status(State(state): State<Arc<AppState>>) -> Response {
    let npcap_now = windows_host::is_npcap_present();
    let (mut status, mut message) = state
        .engine_install_status
        .read()
        .map(|s| (s.status.clone(), s.message.clone()))
        .unwrap_or_else(|_| ("idle".to_string(), String::new()));
    if npcap_now {
        status = "ready".to_string();
        if message.is_empty() {
            message = "Wi-Fi Cut Engine active".to_string();
        }
    }
    Json(json!({
        "status": status,
        "message": message,
        "npcapAvailable": npcap_now
    }))
    .into_response()
}

async fn api_handoff_open(Json(body): Json<Value>) -> Response {
    let url = body.get("url").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
    let ok = tokio::task::spawn_blocking(move || windows_host::open_external_url(&url))
        .await
        .unwrap_or(false);
    Json(json!({ "ok": ok })).into_response()
}

async fn api_bluetooth_state() -> Response {
    let enabled = tokio::task::spawn_blocking(windows_host::get_bluetooth_enabled)
        .await
        .ok()
        .flatten();
    Json(json!({ "ok": enabled.is_some(), "enabled": enabled.unwrap_or(true) })).into_response()
}

async fn api_bluetooth_set(Json(body): Json<Value>) -> Response {
    let enabled = body.get("enabled").and_then(|v| v.as_bool()).unwrap_or(true);
    let ok = tokio::task::spawn_blocking(move || windows_host::set_bluetooth_enabled(enabled))
        .await
        .unwrap_or(false);
    Json(json!({ "ok": ok, "enabled": enabled })).into_response()
}

async fn api_unlock_status() -> Response {
    let res = tokio::task::spawn_blocking(windows_host::get_pc_unlock_status)
        .await
        .unwrap_or_else(|_| json!({ "supported": false, "helperInstalled": false, "passwordConfigured": false }));
    Json(res).into_response()
}

async fn api_unlock_setup_helper() -> Response {
    let res = tokio::task::spawn_blocking(windows_host::setup_pc_unlock_helper)
        .await
        .unwrap_or_else(|_| json!({ "ok": false, "helperInstalled": false }));
    Json(res).into_response()
}

async fn api_unlock_save_password(Json(body): Json<Value>) -> Response {
    let pw = body.get("password").and_then(|v| v.as_str()).unwrap_or("").to_string();
    if pw.is_empty() || pw.len() > 256 {
        return (StatusCode::BAD_REQUEST, Json(json!({ "ok": false }))).into_response();
    }
    let ok = tokio::task::spawn_blocking(move || windows_host::save_pc_unlock_password(&pw))
        .await
        .unwrap_or(false);
    Json(json!({ "ok": ok })).into_response()
}

async fn api_unlock_clear_password() -> Response {
    let ok = tokio::task::spawn_blocking(windows_host::clear_pc_unlock_password)
        .await
        .unwrap_or(false);
    Json(json!({ "ok": ok })).into_response()
}

async fn api_unlock_trigger(Json(body): Json<Value>) -> Response {
    let pw = body
        .get("password")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let res = tokio::task::spawn_blocking(move || windows_host::trigger_pc_unlock(pw.as_deref()))
        .await
        .unwrap_or_else(|_| json!({ "ok": false }));
    Json(res).into_response()
}

#[derive(Deserialize)]
struct KeyboardPollQuery {
    #[serde(rename = "roomId")]
    room_id: Option<String>,
    token: Option<String>,
    after: Option<u64>,
}

async fn api_keyboard_event(
    State(state): State<Arc<AppState>>,
    Json(body): Json<Value>,
) -> Response {
    let room_id = body
        .get("roomId")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    let token = body
        .get("token")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    let role = body
        .get("role")
        .and_then(|v| v.as_str())
        .unwrap_or("mobile")
        .to_string();
    let Some(payload) = body.get("payload").cloned() else {
        return (StatusCode::BAD_REQUEST, Json(json!({ "ok": false }))).into_response();
    };

    // Validate room/token when provided
    let authorized = if room_id.is_empty() {
        true
    } else if let Ok(guard) = state.rooms.read() {
        if let Some(room) = guard.get(&room_id) {
            token.is_empty() || safe_eq(&room.token, &token)
        } else {
            false
        }
    } else {
        false
    };
    if !authorized {
        return (StatusCode::UNAUTHORIZED, Json(json!({ "ok": false }))).into_response();
    }

    let dir = payload
        .get("direction")
        .and_then(|v| v.as_str())
        .unwrap_or("to-pc");
    if dir == "to-pc" && role != "pc" {
        windows_host::handle_keyboard_payload(&payload);
    } else if dir == "to-phone" && !room_id.is_empty() {
        state.enqueue_phone_keyboard(&room_id, payload.clone());
    }
    if !room_id.is_empty() {
        if let Ok(guard) = state.rooms.read() {
            if let Some(room) = guard.get(&room_id) {
                broadcast_room(
                    room,
                    &json!({ "type": "keyboard:event", "payload": payload, "actor": role }),
                    None,
                );
            }
        }
    }
    Json(json!({ "ok": true })).into_response()
}

async fn api_audio_relay_start(
    State(state): State<Arc<AppState>>,
    Json(body): Json<Value>,
) -> Response {
    let room_id = body
        .get("roomId")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    let token = body
        .get("token")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();

    let authorized = if room_id.is_empty() {
        true
    } else if let Ok(guard) = state.rooms.read() {
        guard
            .get(&room_id)
            .map(|r| token.is_empty() || safe_eq(&r.token, &token))
            .unwrap_or(false)
    } else {
        false
    };
    if !authorized {
        return (StatusCode::UNAUTHORIZED, Json(json!({ "ok": false }))).into_response();
    }

    let st_clone = state.clone();
    let target_room = room_id.clone();
    let started = windows_host::start_wasapi_loopback_relay(move |sr, ch, b64| {
        if let Ok(guard) = st_clone.rooms.read() {
            let msg = json!({
                "type": "audio:pcm",
                "senderRole": "pc",
                "sampleRate": sr,
                "channels": ch,
                "pcm": b64,
            });
            if !target_room.is_empty() {
                if let Some(room) = guard.get(&target_room) {
                    broadcast_room(room, &msg, None);
                }
            } else {
                for room in guard.values() {
                    if !room.clients.is_empty() {
                        broadcast_room(room, &msg, None);
                    }
                }
            }
        }
    });
    Json(json!({ "ok": started })).into_response()
}

async fn api_audio_relay_stop() -> Response {
    windows_host::stop_wasapi_loopback_relay();
    Json(json!({ "ok": true })).into_response()
}

async fn api_keyboard_poll(
    State(state): State<Arc<AppState>>,
    Query(q): Query<KeyboardPollQuery>,
) -> Response {
    let room_id = q.room_id.unwrap_or_default().trim().to_string();
    let token = q.token.unwrap_or_default().trim().to_string();
    if room_id.is_empty() || token.is_empty() {
        return (StatusCode::BAD_REQUEST, Json(json!({ "ok": false }))).into_response();
    }

    let valid = state
        .rooms
        .read()
        .ok()
        .and_then(|g| g.get(&room_id).map(|r| safe_eq(&r.token, &token)))
        .unwrap_or(false);
    if !valid {
        return (StatusCode::UNAUTHORIZED, Json(json!({ "ok": false }))).into_response();
    }

    let latest_now = state.keyboard_seq.load(std::sync::atomic::Ordering::SeqCst);
    let after = match q.after {
        Some(v) => v,
        None => {
            return Json(json!({ "ok": true, "seq": latest_now, "events": [] })).into_response();
        }
    };

    let collect_since = |since: u64| -> (u64, Vec<Value>) {
        let mut max_seq = since;
        let mut out = Vec::new();
        if let Ok(q_guard) = state.keyboard_queue.read() {
            for (seq, rid, ev) in q_guard.iter() {
                if *seq > since && rid == &room_id {
                    max_seq = max_seq.max(*seq);
                    out.push(ev.clone());
                }
            }
        }
        (max_seq, out)
    };

    let (seq1, events1) = collect_since(after);
    if !events1.is_empty() {
        return Json(json!({ "ok": true, "seq": seq1, "events": events1 })).into_response();
    }

    let notified = state.keyboard_notify.notified();
    let _ = tokio::time::timeout(std::time::Duration::from_secs(18), notified).await;

    let (seq2, events2) = collect_since(after);
    let final_seq = seq2.max(state.keyboard_seq.load(std::sync::atomic::Ordering::SeqCst));
    Json(json!({ "ok": true, "seq": final_seq, "events": events2 })).into_response()
}

#[derive(Deserialize)]
struct MirrorStreamQuery {
    #[serde(rename = "roomId")]
    room_id: Option<String>,
    token: Option<String>,
}

fn get_or_create_mirror_tx(
    state: &AppState,
    room_id: &str,
) -> tokio::sync::watch::Sender<Option<(u64, axum::body::Bytes)>> {
    if let Ok(guard) = state.mirror_channels.read() {
        if let Some(tx) = guard.get(room_id) {
            return tx.clone();
        }
    }
    let (tx, _rx) = tokio::sync::watch::channel(None);
    if let Ok(mut guard) = state.mirror_channels.write() {
        return guard.entry(room_id.to_string()).or_insert(tx).clone();
    }
    tx
}

async fn api_mirror_push_frame(
    State(state): State<Arc<AppState>>,
    Query(q): Query<MirrorStreamQuery>,
    body: axum::body::Bytes,
) -> Response {
    let room_id = q.room_id.unwrap_or_default().trim().to_string();
    let token = q.token.unwrap_or_default().trim().to_string();
    if room_id.is_empty() || body.is_empty() {
        return (StatusCode::BAD_REQUEST, Json(json!({ "ok": false }))).into_response();
    }
    let valid = state
        .rooms
        .read()
        .ok()
        .and_then(|g| {
            g.get(&room_id)
                .map(|r| token.is_empty() || safe_eq(&r.token, &token))
        })
        .unwrap_or(false);
    if !valid {
        return (StatusCode::UNAUTHORIZED, Json(json!({ "ok": false }))).into_response();
    }

    let seq = state
        .mirror_seq
        .fetch_add(1, std::sync::atomic::Ordering::Relaxed)
        + 1;
    let tx = get_or_create_mirror_tx(&state, &room_id);
    tx.send_replace(Some((seq, body)));
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONNECTION, "keep-alive")
        .header(header::CONTENT_LENGTH, "1")
        .body(axum::body::Body::from("1"))
        .unwrap_or_else(|_| StatusCode::OK.into_response())
}

async fn api_mirror_mjpeg_stream(
    State(state): State<Arc<AppState>>,
    Query(q): Query<MirrorStreamQuery>,
) -> Response {
    let room_id = q.room_id.unwrap_or_default().trim().to_string();
    let token = q.token.unwrap_or_default().trim().to_string();
    if room_id.is_empty() {
        return (StatusCode::BAD_REQUEST, "Missing roomId").into_response();
    }
    let valid = state
        .rooms
        .read()
        .ok()
        .and_then(|g| {
            g.get(&room_id)
                .map(|r| token.is_empty() || safe_eq(&r.token, &token))
        })
        .unwrap_or(false);
    if !valid {
        return (StatusCode::UNAUTHORIZED, "Unauthorized").into_response();
    }

    let tx = get_or_create_mirror_tx(&state, &room_id);
    let rx = tx.subscribe();

    let stream = futures_util::stream::unfold((rx, 0u64), |(mut rx, mut last_seq)| async move {
        loop {
            let latest = rx.borrow_and_update().clone();
            if let Some((seq, bytes)) = latest {
                if seq != last_seq {
                    last_seq = seq;
                    let mut chunk = Vec::with_capacity(bytes.len() + 128);
                    chunk.extend_from_slice(
                        b"--adrustyframe\r\nContent-Type: image/jpeg\r\nContent-Length: ",
                    );
                    chunk.extend_from_slice(bytes.len().to_string().as_bytes());
                    chunk.extend_from_slice(b"\r\n\r\n");
                    chunk.extend_from_slice(&bytes);
                    chunk.extend_from_slice(b"\r\n");
                    return Some((
                        Ok::<axum::body::Bytes, std::convert::Infallible>(
                            axum::body::Bytes::from(chunk),
                        ),
                        (rx, last_seq),
                    ));
                }
            }
            if rx.changed().await.is_err() {
                return None;
            }
        }
    });

    Response::builder()
        .status(StatusCode::OK)
        .header(
            header::CONTENT_TYPE,
            "multipart/x-mixed-replace; boundary=adrustyframe",
        )
        .header(header::CACHE_CONTROL, "no-store, no-cache, must-revalidate")
        .header("Pragma", "no-cache")
        .body(axum::body::Body::from_stream(stream))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

async fn api_window_mirror_frame(
    State(state): State<Arc<AppState>>,
    Json(body): Json<Value>,
) -> Response {
    let action = body.get("action").and_then(|v| v.as_str()).unwrap_or("open");
    let cmd = match action {
        "open" => {
            let room_id = body.get("roomId").and_then(|v| v.as_str()).unwrap_or("");
            let token = body.get("token").and_then(|v| v.as_str()).unwrap_or("");
            let brand = body.get("brand").and_then(|v| v.as_str()).unwrap_or("");
            let name = body.get("name").and_then(|v| v.as_str()).unwrap_or("");
            let enc = |s: &str| -> String {
                s.bytes()
                    .map(|b| {
                        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
                            (b as char).to_string()
                        } else {
                            format!("%{:02X}", b)
                        }
                    })
                    .collect()
            };
            format!(
                "mirror:open:room={}&token={}&brand={}&name={}",
                enc(room_id),
                enc(token),
                enc(brand),
                enc(name)
            )
        }
        "close" => "mirror:close".to_string(),
        "drag" => "mirror:drag".to_string(),
        "minimize" => "mirror:minimize".to_string(),
        "maximize" => "mirror:maximize".to_string(),
        "pin" => {
            let pinned = body.get("pinned").and_then(|v| v.as_bool()).unwrap_or(false);
            format!("mirror:pin:{}", if pinned { "true" } else { "false" })
        }
        "size" => {
            let w = body.get("width").and_then(|v| v.as_f64()).unwrap_or(384.0);
            let h = body.get("height").and_then(|v| v.as_f64()).unwrap_or(796.0);
            format!("mirror:size:{w}:{h}")
        }
        _ => return (StatusCode::BAD_REQUEST, Json(json!({ "ok": false }))).into_response(),
    };
    let _ = state.win_tx.send(cmd);
    Json(json!({ "ok": true })).into_response()
}

async fn api_window_action(
    State(state): State<Arc<AppState>>,
    Path(action): Path<String>,
) -> Response {
    let mapped = match action.as_str() {
        "minimize" => Some("minimize"),
        "maximize" => Some("maximize"),
        "close" => Some("close"),
        "show" => Some("show"),
        "drag" => Some("drag"),
        _ => None,
    };
    if let Some(cmd) = mapped {
        let _ = state.win_tx.send(cmd.to_string());
        return Json(json!({ "ok": true })).into_response();
    }
    (StatusCode::BAD_REQUEST, Json(json!({ "ok": false }))).into_response()
}

async fn api_window_prompt(
    State(state): State<Arc<AppState>>,
    Json(body): Json<Value>,
) -> Response {
    let action = body.get("action").and_then(|v| v.as_str()).unwrap_or("open");
    if action == "close" {
        let _ = state.win_tx.send("prompt:close".to_string());
        return Json(json!({ "ok": true })).into_response();
    }
    if action == "decide" {
        let kind = body.get("kind").and_then(|v| v.as_str()).unwrap_or("files");
        let accepted = body.get("accepted").and_then(|v| v.as_bool());
        let decision_json = json!({ "kind": kind, "accepted": accepted }).to_string();
        let encoded = URL_SAFE_NO_PAD.encode(decision_json.as_bytes());
        let show_suffix = if accepted == Some(true) { ":show" } else { "" };
        let _ = state
            .win_tx
            .send(format!("prompt:decide:{encoded}{show_suffix}"));
        return Json(json!({ "ok": true })).into_response();
    }

    let kind = body.get("kind").and_then(|v| v.as_str()).unwrap_or("files");
    let style = body.get("style").and_then(|v| v.as_str()).unwrap_or("island");
    let title = body
        .get("title")
        .and_then(|v| v.as_str())
        .unwrap_or("Phone permission request");
    let subtitle = body
        .get("subtitle")
        .and_then(|v| v.as_str())
        .unwrap_or("Respond from desktop popup");
    let count_text = body.get("countText").and_then(|v| v.as_str()).unwrap_or("");
    let thumb_data_url = body
        .get("thumbDataUrl")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let theme = body.get("theme").and_then(|v| v.as_str()).unwrap_or("slate");
    let accent = body.get("accent").and_then(|v| v.as_str()).unwrap_or("blue");
    let payload_json = json!({
        "kind": kind,
        "style": style,
        "title": title,
        "subtitle": subtitle,
        "countText": count_text,
        "thumbDataUrl": thumb_data_url,
        "theme": theme,
        "accent": accent
    })
    .to_string();
    let encoded = URL_SAFE_NO_PAD.encode(payload_json.as_bytes());
    let mode_prefix = if style == "toast" { "toast" } else { "island" };
    let _ = state.win_tx.send(format!("prompt:open:{mode_prefix}:{encoded}"));
    Json(json!({ "ok": true })).into_response()
}

async fn api_window_prefs(
    State(state): State<Arc<AppState>>,
    Json(body): Json<Value>,
) -> Response {
    if let Ok(mut prefs) = state.desktop_prefs.write() {
        if let Some(b) = body.get("dynamicIslandEnabled").and_then(|v| v.as_bool()) {
            prefs.dynamic_island_enabled = b;
        }
        if let Some(b) = body.get("showMessageNotifications").and_then(|v| v.as_bool()) {
            prefs.msg_notifs = b;
        }
        if let Some(b) = body.get("showMessagePreviewInNotification").and_then(|v| v.as_bool()) {
            prefs.msg_preview = b;
        }
        if let Some(b) = body.get("showAccessNotifications").and_then(|v| v.as_bool()) {
            prefs.access_notifs = b;
        }
        if let Some(s) = body.get("theme").and_then(|v| v.as_str()) {
            prefs.theme = s.chars().take(32).collect();
        }
        if let Some(s) = body.get("accent").and_then(|v| v.as_str()) {
            prefs.accent = s.chars().take(32).collect();
        }
    }
    Json(json!({ "ok": true })).into_response()
}

async fn api_window_island(
    State(state): State<Arc<AppState>>,
    Json(body): Json<Value>,
) -> Response {
    let action = body.get("action").and_then(|v| v.as_str()).unwrap_or("open");
    if action == "hide" || action == "close" {
        let _ = state.win_tx.send("island:hide".to_string());
        return Json(json!({ "ok": true })).into_response();
    }
    if action == "decide" {
        let kind = body.get("kind").and_then(|v| v.as_str()).unwrap_or("message");
        let accepted = body.get("accepted").and_then(|v| v.as_bool());
        let decision_json = json!({ "kind": kind, "accepted": accepted }).to_string();
        let encoded = URL_SAFE_NO_PAD.encode(decision_json.as_bytes());
        let show_suffix = if accepted == Some(true) { ":show" } else { "" };
        let _ = state
            .win_tx
            .send(format!("island:decide:{encoded}{show_suffix}"));
        return Json(json!({ "ok": true })).into_response();
    }

    let id = body.get("id").and_then(|v| v.as_str()).unwrap_or("");
    let kind = body.get("kind").and_then(|v| v.as_str()).unwrap_or("message");
    let title = body
        .get("title")
        .and_then(|v| v.as_str())
        .unwrap_or("AD Rusty");
    let subtitle = body
        .get("subtitle")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let count_text = body.get("countText").and_then(|v| v.as_str()).unwrap_or("");
    let tone = body.get("tone").and_then(|v| v.as_str()).unwrap_or("accent");
    let theme = body.get("theme").and_then(|v| v.as_str()).unwrap_or("slate");
    let accent = body.get("accent").and_then(|v| v.as_str()).unwrap_or("blue");
    let interactive = body
        .get("interactive")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let thumb_data_url = body
        .get("thumbDataUrl")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let payload_json = json!({
        "id": id,
        "kind": kind,
        "title": title,
        "subtitle": subtitle,
        "countText": count_text,
        "tone": tone,
        "theme": theme,
        "accent": accent,
        "interactive": interactive,
        "thumbDataUrl": thumb_data_url
    })
    .to_string();
    let encoded = URL_SAFE_NO_PAD.encode(payload_json.as_bytes());
    let _ = state.win_tx.send(format!("island:open:{encoded}"));
    Json(json!({ "ok": true })).into_response()
}

async fn api_audio_bridge_qr() -> Response {
    let data = tokio::task::spawn_blocking(audio_bridge::get_qr_data)
        .await
        .unwrap_or_else(|_| audio_bridge::get_qr_data());
    Json(data).into_response()
}

async fn api_audio_bridge_regenerate_token() -> Response {
    match tokio::task::spawn_blocking(audio_bridge::regenerate_session_token).await {
        Ok(Ok(data)) => Json(json!({ "ok": true, "data": data })).into_response(),
        Ok(Err(err)) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "ok": false, "error": err })),
        )
            .into_response(),
        Err(_) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "ok": false, "error": "Failed to regenerate token" })),
        )
            .into_response(),
    }
}

async fn api_audio_bridge_devices() -> Response {
    match tokio::task::spawn_blocking(audio_bridge::list_devices).await {
        Ok(Ok(devices)) => Json(json!({ "ok": true, "devices": devices })).into_response(),
        Ok(Err(err)) => Json(json!({ "ok": false, "devices": [], "error": err })).into_response(),
        Err(_) => Json(json!({ "ok": false, "devices": [], "error": "Device scan failed" }))
            .into_response(),
    }
}

async fn api_audio_bridge_start() -> Response {
    match tokio::task::spawn_blocking(audio_bridge::start_receiver).await {
        Ok(Ok(data)) => Json(json!({ "ok": true, "data": data })).into_response(),
        Ok(Err(err)) => (
            StatusCode::BAD_REQUEST,
            Json(json!({ "ok": false, "error": err })),
        )
            .into_response(),
        Err(_) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "ok": false, "error": "Failed to start UDP audio receiver" })),
        )
            .into_response(),
    }
}

async fn api_audio_bridge_stop() -> Response {
    let _ = tokio::task::spawn_blocking(audio_bridge::stop_receiver).await;
    let stats = audio_bridge::get_stats();
    Json(json!({ "ok": true, "stats": stats })).into_response()
}

async fn api_audio_bridge_set_device(Json(body): Json<Value>) -> Response {
    let device_id = body
        .get("deviceId")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    match tokio::task::spawn_blocking(move || audio_bridge::set_output_device(device_id)).await {
        Ok(Ok(stats)) => Json(json!({ "ok": true, "stats": stats })).into_response(),
        Ok(Err(err)) => (
            StatusCode::BAD_REQUEST,
            Json(json!({ "ok": false, "error": err })),
        )
            .into_response(),
        Err(_) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "ok": false, "error": "Failed to switch output device" })),
        )
            .into_response(),
    }
}

async fn api_audio_bridge_set_channels(Json(body): Json<Value>) -> Response {
    let ch = body.get("channels").and_then(|v| v.as_u64()).unwrap_or(2) as u8;
    match tokio::task::spawn_blocking(move || audio_bridge::set_channel_mode(ch)).await {
        Ok(Ok(data)) => Json(json!({ "ok": true, "data": data })).into_response(),
        Ok(Err(err)) => (
            StatusCode::BAD_REQUEST,
            Json(json!({ "ok": false, "error": err })),
        )
            .into_response(),
        Err(_) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "ok": false, "error": "Failed to set channel mode" })),
        )
            .into_response(),
    }
}

async fn api_audio_bridge_set_buffer(Json(body): Json<Value>) -> Response {
    let ms = body.get("bufferMs").and_then(|v| v.as_u64()).unwrap_or(50) as u32;
    let stats = audio_bridge::set_buffer_ms(ms);
    Json(json!({ "ok": true, "stats": stats })).into_response()
}

async fn api_audio_bridge_set_volume(Json(body): Json<Value>) -> Response {
    let vol = body.get("volume").and_then(|v| v.as_f64()).unwrap_or(0.5) as f32;
    let stats = audio_bridge::set_volume(vol);
    Json(json!({ "ok": true, "stats": stats })).into_response()
}

async fn api_audio_bridge_set_muted(Json(body): Json<Value>) -> Response {
    let muted = body.get("muted").and_then(|v| v.as_bool()).unwrap_or(false);
    let stats = audio_bridge::set_muted(muted);
    Json(json!({ "ok": true, "stats": stats })).into_response()
}

async fn api_audio_bridge_stats() -> Response {
    let stats = audio_bridge::get_stats();
    Json(stats).into_response()
}

fn is_private_or_reserved_ipv4(ip: Ipv4Addr) -> bool {
    let [a, b, c, _] = ip.octets();
    a == 0
        || a == 10
        || a == 127
        || (a == 100 && (64..=127).contains(&b))
        || (a == 169 && b == 254)
        || (a == 172 && (16..=31).contains(&b))
        || (a == 192 && b == 168)
        || (a == 192 && b == 0 && c == 0)
        || (a == 198 && (b == 18 || b == 19))
        || a >= 224
}

fn is_private_or_reserved_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => is_private_or_reserved_ipv4(v4),
        IpAddr::V6(v6) => {
            if v6.is_unspecified() || v6.is_loopback() || v6.is_multicast() {
                return true;
            }
            if let Some(v4) = v6.to_ipv4_mapped() {
                return is_private_or_reserved_ipv4(v4);
            }
            let seg0 = v6.segments()[0];
            (seg0 & 0xfe00) == 0xfc00 || (seg0 & 0xffc0) == 0xfe80
        }
    }
}

async fn validate_public_stream_url(raw: &str) -> Option<url::Url> {
    if raw.is_empty() || raw.len() > 2048 {
        return None;
    }
    let parsed = url::Url::parse(raw).ok()?;
    let scheme = parsed.scheme();
    if scheme != "http" && scheme != "https" {
        return None;
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return None;
    }
    let host = parsed.host_str()?.trim_matches(['[', ']']).to_ascii_lowercase();
    if host.is_empty()
        || host == "localhost"
        || host.ends_with(".local")
        || host.ends_with(".internal")
    {
        return None;
    }
    if let Ok(ip) = host.parse::<IpAddr>() {
        return if is_private_or_reserved_ip(ip) {
            None
        } else {
            Some(parsed)
        };
    }
    let port = parsed.port_or_known_default().unwrap_or(80);
    let addrs = tokio::net::lookup_host((host.as_str(), port)).await.ok()?;
    let mut found = false;
    for sa in addrs {
        found = true;
        if is_private_or_reserved_ip(sa.ip()) {
            return None;
        }
    }
    if found { Some(parsed) } else { None }
}

fn encode_proxy_url(abs_url: &str, custom_ua: Option<&str>, custom_referer: Option<&str>) -> String {
    let encoded: String = url::form_urlencoded::byte_serialize(abs_url.as_bytes()).collect();
    let mut out = format!("/api/koora/proxy?url={encoded}&hls=1");
    if let Some(ua) = custom_ua.filter(|s| !s.is_empty()) {
        let enc_ua: String = url::form_urlencoded::byte_serialize(ua.as_bytes()).collect();
        out.push_str("&ua=");
        out.push_str(&enc_ua);
    }
    if let Some(rf) = custom_referer.filter(|s| !s.is_empty()) {
        let enc_rf: String = url::form_urlencoded::byte_serialize(rf.as_bytes()).collect();
        out.push_str("&referer=");
        out.push_str(&enc_rf);
    }
    out
}

fn trim_live_hls_window(manifest: &str) -> String {
    if manifest.contains("#EXT-X-ENDLIST") || manifest.contains("#EXT-X-STREAM-INF:") {
        return manifest.to_string();
    }
    let mut headers: Vec<&str> = Vec::new();
    let mut segments: Vec<Vec<&str>> = Vec::new();
    let mut current_seg: Vec<&str> = Vec::new();
    let mut seen_seg = false;
    for raw in manifest.lines() {
        let t = raw.trim();
        if t.is_empty() {
            continue;
        }
        if !seen_seg
            && t.starts_with('#')
            && !t.starts_with("#EXTINF:")
            && !t.starts_with("#EXT-X-PROGRAM-DATE-TIME:")
        {
            headers.push(raw);
            continue;
        }
        seen_seg = true;
        current_seg.push(raw);
        if !t.starts_with('#') {
            segments.push(current_seg);
            current_seg = Vec::new();
        }
    }
    if segments.len() <= 32 {
        return manifest.to_string();
    }
    let keep_count = 22usize;
    let drop_count = segments.len() - keep_count;
    let mut last_key: Option<&str> = None;
    let mut last_map: Option<&str> = None;
    let mut dropped_disc: u64 = 0;
    for seg in &segments[..drop_count] {
        for s_line in seg {
            let st = s_line.trim();
            if st.starts_with("#EXT-X-KEY:") {
                last_key = Some(*s_line);
            } else if st.starts_with("#EXT-X-MAP:") {
                last_map = Some(*s_line);
            } else if st.starts_with("#EXT-X-DISCONTINUITY")
                && !st.starts_with("#EXT-X-DISCONTINUITY-SEQUENCE:")
            {
                dropped_disc += 1;
            }
        }
    }
    let mut has_media_seq = false;
    let mut has_disc_seq = false;
    let mut has_key_in_header = false;
    let mut has_map_in_header = false;
    let mut out: Vec<String> = Vec::new();
    for h in headers {
        let ht = h.trim();
        if let Some(rest) = ht.strip_prefix("#EXT-X-MEDIA-SEQUENCE:") {
            has_media_seq = true;
            if let Ok(seq) = rest.trim().parse::<u64>() {
                out.push(format!("#EXT-X-MEDIA-SEQUENCE:{}", seq + drop_count as u64));
            } else {
                out.push(h.to_string());
            }
        } else if let Some(rest) = ht.strip_prefix("#EXT-X-DISCONTINUITY-SEQUENCE:") {
            has_disc_seq = true;
            if let Ok(dseq) = rest.trim().parse::<u64>() {
                out.push(format!("#EXT-X-DISCONTINUITY-SEQUENCE:{}", dseq + dropped_disc));
            } else {
                out.push(h.to_string());
            }
        } else if ht.starts_with("#EXT-X-KEY:") {
            has_key_in_header = true;
            out.push(last_key.unwrap_or(h).to_string());
        } else if ht.starts_with("#EXT-X-MAP:") {
            has_map_in_header = true;
            out.push(last_map.unwrap_or(h).to_string());
        } else {
            out.push(h.to_string());
        }
    }
    if !has_media_seq {
        out.push(format!("#EXT-X-MEDIA-SEQUENCE:{drop_count}"));
    }
    if !has_disc_seq && dropped_disc > 0 {
        out.push(format!("#EXT-X-DISCONTINUITY-SEQUENCE:{dropped_disc}"));
    }
    if !has_key_in_header {
        if let Some(k) = last_key {
            out.push(k.to_string());
        }
    }
    if !has_map_in_header {
        if let Some(m) = last_map {
            out.push(m.to_string());
        }
    }
    for seg in &segments[drop_count..] {
        for s_line in seg {
            out.push((*s_line).to_string());
        }
    }
    out.join("\n")
}

fn rewrite_hls_manifest(
    raw_manifest: &str,
    base: &url::Url,
    custom_ua: Option<&str>,
    custom_referer: Option<&str>,
) -> String {
    let manifest = trim_live_hls_window(raw_manifest);
    let wrap_ref = |r: &str| -> String {
        match base.join(r.trim()) {
            Ok(abs) if abs.scheme() == "http" || abs.scheme() == "https" => {
                encode_proxy_url(abs.as_str(), custom_ua, custom_referer)
            }
            _ => r.to_string(),
        }
    };

    manifest
        .lines()
        .map(|line| {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                return line.to_string();
            }
            if trimmed.starts_with('#') {
                let mut rebuilt = String::with_capacity(line.len() + 64);
                let mut rest = line;
                while let Some(uri_idx) = rest.find("URI=\"") {
                    rebuilt.push_str(&rest[..uri_idx + 5]);
                    let after_open = &rest[uri_idx + 5..];
                    if let Some(end_q) = after_open.find('"') {
                        rebuilt.push_str(&wrap_ref(&after_open[..end_q]));
                        rebuilt.push('"');
                        rest = &after_open[end_q + 1..];
                    } else {
                        rebuilt.push_str(after_open);
                        rest = "";
                        break;
                    }
                }
                rebuilt.push_str(rest);
                return rebuilt;
            }
            wrap_ref(trimmed)
        })
        .collect::<Vec<_>>()
        .join("\n")
}

static ACTIVE_MAC_STREAMS: std::sync::OnceLock<
    std::sync::Mutex<HashMap<String, windows_host::StreamAbortHandle>>,
> = std::sync::OnceLock::new();

fn mac_slot_key(u: &url::Url) -> Option<String> {
    let host = u.host_str()?.to_ascii_lowercase();
    for (k, v) in u.query_pairs() {
        if k.eq_ignore_ascii_case("mac") && !v.trim().is_empty() {
            return Some(format!("{}|{}", host, v.trim().to_ascii_lowercase()));
        }
    }
    None
}

async fn release_mac_slot_before_open(slot_key: Option<&str>) {
    let Some(key) = slot_key else {
        return;
    };
    let map = ACTIVE_MAC_STREAMS.get_or_init(|| std::sync::Mutex::new(HashMap::new()));
    let prev = map.lock().ok().and_then(|mut g| g.remove(key));
    if let Some(mut handle) = prev {
        handle.abort();
        drop(handle);
        tokio::time::sleep(std::time::Duration::from_millis(280)).await;
    }
}

fn register_mac_slot_handle(slot_key: Option<&str>, mut abort: windows_host::StreamAbortHandle) {
    let Some(key) = slot_key else {
        abort.disarm();
        return;
    };
    let map = ACTIVE_MAC_STREAMS.get_or_init(|| std::sync::Mutex::new(HashMap::new()));
    if let Ok(mut g) = map.lock() {
        if let Some(mut old) = g.insert(key.to_string(), abort) {
            old.disarm();
        }
    } else {
        abort.disarm();
    }
}

fn inspect_mpegts_codecs(buf: &[u8]) -> (bool, &'static str, &'static str) {
    // Locate valid 188-byte MPEG-TS sync boundary (0x47 ... +188 == 0x47)
    let mut start_idx = None;
    let max_scan = buf.len().min(4096);
    for i in 0..max_scan {
        if buf[i] == 0x47 && (i + 188 >= buf.len() || buf[i + 188] == 0x47) {
            if i + 376 >= buf.len() || buf[i + 376] == 0x47 {
                start_idx = Some(i);
                break;
            }
        }
    }
    let Some(start) = start_idx else {
        return (false, "unknown", "unknown");
    };

    let mut pmt_pid: Option<u16> = None;
    let mut video_codec: &'static str = "unknown";
    let mut audio_codec: &'static str = "unknown";

    let mut i = start;
    while i + 188 <= buf.len() {
        if buf[i] != 0x47 {
            i += 1;
            continue;
        }
        let pid = (((buf[i + 1] & 0x1f) as u16) << 8) | (buf[i + 2] as u16);
        let pusi = (buf[i + 1] & 0x40) != 0;
        let afc = (buf[i + 3] >> 4) & 0x03;
        if afc == 2 || afc == 0 {
            i += 188;
            continue;
        }
        let mut off = i + 4;
        if afc == 3 && off < i + 188 {
            off += 1 + (buf[off] as usize);
        }
        if pusi && off < i + 188 {
            off += 1 + (buf[off] as usize);
        }
        if pid == 0 && off + 12 < i + 188 {
            let sec_len = ((((buf[off + 1] & 0x0f) as usize) << 8) | (buf[off + 2] as usize))
                .min(i + 188 - off - 3);
            let mut p = off + 8;
            let end = (off + 3 + sec_len).saturating_sub(4).min(i + 188);
            while p + 4 <= end {
                let prog = ((buf[p] as u16) << 8) | (buf[p + 1] as u16);
                let mpid = (((buf[p + 2] & 0x1f) as u16) << 8) | (buf[p + 3] as u16);
                if prog != 0 {
                    pmt_pid = Some(mpid);
                    break;
                }
                p += 4;
            }
        } else if Some(pid) == pmt_pid && off + 12 < i + 188 {
            let sec_len = ((((buf[off + 1] & 0x0f) as usize) << 8) | (buf[off + 2] as usize))
                .min(i + 188 - off - 3);
            let prog_info_len =
                (((buf[off + 10] & 0x0f) as usize) << 8) | (buf[off + 11] as usize);
            let mut p = off + 12 + prog_info_len;
            let end = (off + 3 + sec_len).saturating_sub(4).min(i + 188);
            while p + 5 <= end {
                let st = buf[p];
                let es_len = (((buf[p + 3] & 0x0f) as usize) << 8) | (buf[p + 4] as usize);
                match st {
                    0x1b => video_codec = "h264",
                    0x24 => video_codec = "hevc",
                    0x01 | 0x02 => {
                        if video_codec == "unknown" {
                            video_codec = "mpeg2";
                        }
                    }
                    0x0f | 0x11 => audio_codec = "aac",
                    0x03 | 0x04 => {
                        if audio_codec == "unknown" {
                            audio_codec = "mp2";
                        }
                    }
                    0x81 | 0x87 | 0x06 => {
                        if audio_codec == "unknown" {
                            audio_codec = "ac3";
                        }
                    }
                    _ => {}
                }
                p += 5 + es_len;
            }
            if video_codec != "unknown" {
                break;
            }
        }
        i += 188;
    }

    (true, video_codec, audio_codec)
}

fn is_xtream_live_url(url_str: &str) -> bool {
    let Ok(parsed) = url::Url::parse(url_str) else {
        return false;
    };
    let parts: Vec<&str> = parsed.path().split('/').filter(|s| !s.is_empty()).collect();
    if parts.len() == 3 && !parts[2].is_empty() && parts[2].bytes().all(|b| b.is_ascii_digit()) {
        return true;
    }
    if parts.len() == 4 && parts[0].eq_ignore_ascii_case("live") {
        let last = parts[3].strip_suffix(".ts").unwrap_or(parts[3]);
        if !last.is_empty() && last.bytes().all(|b| b.is_ascii_digit()) {
            return true;
        }
    }
    false
}

fn default_koora_ua_for_url(url_str: &str) -> &'static str {
    let lower = url_str.to_ascii_lowercase();
    if lower.contains("extension=ts")
        || lower.contains("output=ts")
        || lower.contains("play/live.php")
        || lower.ends_with(".ts")
        || is_xtream_live_url(url_str)
    {
        "VLC/3.0.20 LibVLC/3.0.20"
    } else {
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36"
    }
}

static KOORA_HTTP_CLIENT: std::sync::OnceLock<reqwest::Client> = std::sync::OnceLock::new();
static KOORA_HTTP1_CLIENT: std::sync::OnceLock<reqwest::Client> = std::sync::OnceLock::new();

fn koora_http_client() -> &'static reqwest::Client {
    KOORA_HTTP_CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(std::time::Duration::from_secs(8))
            .pool_idle_timeout(std::time::Duration::from_secs(25))
            .tcp_nodelay(true)
            .pool_max_idle_per_host(8)
            .build()
            .expect("failed to initialize Koora HTTP streaming client")
    })
}

fn koora_http1_client() -> &'static reqwest::Client {
    KOORA_HTTP1_CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .http1_only()
            .connect_timeout(std::time::Duration::from_secs(8))
            .pool_idle_timeout(std::time::Duration::from_secs(15))
            .tcp_nodelay(true)
            .pool_max_idle_per_host(4)
            .build()
            .expect("failed to initialize Koora HTTP/1.1 fallback client")
    })
}

fn sanitize_byte_range_header(raw: Option<&str>) -> Option<String> {
    let s = raw?.trim();
    let rest = s.strip_prefix("bytes=")?;
    if rest.is_empty() || rest.len() > 40 || rest.contains(',') {
        return None;
    }
    let mut parts = rest.splitn(2, '-');
    let a = parts.next()?;
    let b = parts.next()?;
    if a.is_empty() && b.is_empty() {
        return None;
    }
    if (!a.is_empty() && !a.bytes().all(|c| c.is_ascii_digit()))
        || (!b.is_empty() && !b.bytes().all(|c| c.is_ascii_digit()))
    {
        return None;
    }
    Some(format!("bytes={a}-{b}"))
}

fn extract_ts_packet_pts(pkt: &[u8]) -> Option<u64> {
    if pkt.len() < 188 || pkt[0] != 0x47 {
        return None;
    }
    let pusi = (pkt[1] & 0x40) != 0;
    if !pusi {
        return None;
    }
    let pid = (((pkt[1] & 0x1f) as u16) << 8) | (pkt[2] as u16);
    if pid == 0 || pid == 0x1fff {
        return None;
    }
    let afc = (pkt[3] >> 4) & 0x03;
    if afc == 0 || afc == 2 {
        return None;
    }
    let mut off = 4usize;
    if afc == 3 {
        if off >= 188 {
            return None;
        }
        off += 1 + (pkt[off] as usize);
    }
    if off + 14 > 188 {
        return None;
    }
    // PES start code prefix 0x000001
    if pkt[off] != 0x00 || pkt[off + 1] != 0x00 || pkt[off + 2] != 0x01 {
        return None;
    }
    let stream_id = pkt[off + 3];
    // Video (0xE0..=0xEF) or Audio (0xC0..=0xDF) PES packets
    if !((0xc0..=0xef).contains(&stream_id)) {
        return None;
    }
    let pts_dts_flags = (pkt[off + 7] >> 6) & 0x03;
    if (pts_dts_flags & 0x02) == 0 {
        return None;
    }
    let p = off + 9;
    if p + 5 > 188 {
        return None;
    }
    let pts: u64 = (((pkt[p] as u64 & 0x0e) << 29)
        | ((pkt[p + 1] as u64) << 22)
        | (((pkt[p + 2] as u64) & 0xfe) << 14)
        | ((pkt[p + 3] as u64) << 7)
        | (((pkt[p + 4] as u64) & 0xfe) >> 1))
        & 0x1_ffff_ffff;
    Some(pts)
}

/// Signed 33-bit MPEG-TS PTS difference (a - b) in 90kHz ticks.
fn pts_diff_signed(a: u64, b: u64) -> i64 {
    const MOD: i64 = 1i64 << 33;
    const HALF: i64 = 1i64 << 32;
    let mut d = (a as i64) - (b as i64);
    if d > HALF {
        d -= MOD;
    } else if d < -HALF {
        d += MOD;
    }
    d
}

struct MpegTsStitchState {
    highest_pts: Option<u64>,
    pmt_pid: Option<u16>,
    remainder: Vec<u8>,
    catching_up: bool,
    catchup_started_at: std::time::Instant,
    catchup_packets_seen: u32,
}

impl MpegTsStitchState {
    fn new() -> Self {
        Self {
            highest_pts: None,
            pmt_pid: None,
            remainder: Vec::with_capacity(512),
            catching_up: false,
            catchup_started_at: std::time::Instant::now(),
            catchup_packets_seen: 0,
        }
    }

    fn begin_reconnect_stitch(&mut self) {
        self.remainder.clear();
        self.catching_up = self.highest_pts.is_some();
        self.catchup_started_at = std::time::Instant::now();
        self.catchup_packets_seen = 0;
    }

    fn process_chunk(&mut self, incoming: &[u8]) -> Vec<u8> {
        self.remainder.extend_from_slice(incoming);
        let mut out = Vec::with_capacity(self.remainder.len());

        // Align to 188-byte MPEG-TS 0x47 sync boundary
        let mut pos = 0usize;
        let len = self.remainder.len();
        while pos < len {
            if self.remainder[pos] == 0x47
                && (pos + 188 >= len || self.remainder[pos + 188] == 0x47)
            {
                break;
            }
            pos += 1;
        }

        while pos + 188 <= len {
            if self.remainder[pos] != 0x47 {
                pos += 1;
                continue;
            }
            let pkt = &self.remainder[pos..pos + 188];
            let pid = (((pkt[1] & 0x1f) as u16) << 8) | (pkt[2] as u16);

            // Track PMT PID from PAT so PAT/PMT tables always pass cleanly during reconnect stitching
            if pid == 0 {
                let pusi = (pkt[1] & 0x40) != 0;
                let afc = (pkt[3] >> 4) & 0x03;
                if afc == 1 || afc == 3 {
                    let mut off = 4usize;
                    if afc == 3 && off < 188 {
                        off += 1 + (pkt[off] as usize);
                    }
                    if pusi && off < 188 {
                        off += 1 + (pkt[off] as usize);
                    }
                    if off + 12 < 188 {
                        let prog = ((pkt[off + 8] as u16) << 8) | (pkt[off + 9] as u16);
                        let mpid = (((pkt[off + 10] & 0x1f) as u16) << 8) | (pkt[off + 11] as u16);
                        if prog != 0 && mpid != 0 {
                            self.pmt_pid = Some(mpid);
                        }
                    }
                }
            }

            let maybe_pts = extract_ts_packet_pts(pkt);
            if self.catching_up {
                self.catchup_packets_seen = self.catchup_packets_seen.saturating_add(1);
                let timed_out = self.catchup_started_at.elapsed()
                    > std::time::Duration::from_millis(8500)
                    || self.catchup_packets_seen > 180_000;

                if let (Some(pts), Some(high)) = (maybe_pts, self.highest_pts) {
                    let diff = pts_diff_signed(pts, high);
                    // Resume immediately once the reconnected stream passes our exact last emitted PTS,
                    // OR if the server jumped to a brand-new PTS epoch (> 180s away).
                    if diff > 900 || diff.abs() > 180 * 90_000 {
                        self.catching_up = false;
                        self.highest_pts = Some(pts);
                        out.extend_from_slice(pkt);
                    } else if pid == 0 || Some(pid) == self.pmt_pid {
                        out.extend_from_slice(pkt);
                    }
                } else if timed_out {
                    self.catching_up = false;
                    if let Some(pts) = maybe_pts {
                        self.highest_pts = Some(pts);
                    }
                    out.extend_from_slice(pkt);
                } else if pid == 0 || Some(pid) == self.pmt_pid {
                    out.extend_from_slice(pkt);
                }
            } else {
                if let Some(pts) = maybe_pts {
                    match self.highest_pts {
                        None => self.highest_pts = Some(pts),
                        Some(high) => {
                            let diff = pts_diff_signed(pts, high);
                            if diff > 0 || diff.abs() > 95 * 90_000 {
                                self.highest_pts = Some(pts);
                            }
                        }
                    }
                }
                out.extend_from_slice(pkt);
            }

            pos += 188;
        }

        if pos > 0 {
            self.remainder.drain(0..pos);
        }
        if self.remainder.len() > 65536 {
            self.remainder.clear();
        }
        out
    }
}

struct UnifiedStreamOpen {
    head: windows_host::HttpStreamHead,
    content_length: Option<u64>,
    content_range: Option<String>,
    transport: &'static str,
}

async fn open_stream_hop_reqwest(
    client: &reqwest::Client,
    transport_label: &'static str,
    target: &url::Url,
    custom_ua: Option<&str>,
    custom_referer: Option<&str>,
    byte_range: Option<&str>,
) -> Result<UnifiedStreamOpen, String> {
    let ua = custom_ua
        .map(|s| s.replace(['\r', '\n'], "").trim().chars().take(240).collect::<String>())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| default_koora_ua_for_url(target.as_str()).to_string());

    let path_low = target.path().to_ascii_lowercase();
    let query_low = target.query().unwrap_or("").to_ascii_lowercase();
    let is_playlist_url = path_low.ends_with(".m3u8") || path_low.ends_with(".m3u");
    let is_binary_media = !is_playlist_url
        && (query_low.contains("extension=ts")
            || query_low.contains("output=ts")
            || path_low.ends_with(".ts")
            || path_low.ends_with(".m4s")
            || path_low.ends_with(".mp4")
            || path_low.ends_with(".aac"));

    let mut req = client
        .get(target.as_str())
        .header(reqwest::header::USER_AGENT, ua)
        .header(reqwest::header::ACCEPT, "*/*");

    // CRITICAL: NEVER set Accept-Encoding manually on playlists or non-binary URLs!
    // Setting Accept-Encoding manually disables reqwest's built-in gzip/deflate/brotli
    // decompressor and breaks Brotli/Gzipped HLS CDNs (Medi1, EasyBroadcast, Akamai, etc.).
    if is_binary_media {
        req = req.header(reqwest::header::ACCEPT_ENCODING, "identity");
    }

    if let Some(rng) = byte_range {
        req = req.header(reqwest::header::RANGE, rng);
    }

    if let Some(raw_ref) = custom_referer {
        let ref_clean = raw_ref
            .replace(['\r', '\n'], "")
            .trim()
            .chars()
            .take(512)
            .collect::<String>();
        let ref_lower = ref_clean.to_ascii_lowercase();
        if !ref_clean.is_empty()
            && (ref_lower.starts_with("http://") || ref_lower.starts_with("https://"))
        {
            req = req.header(reqwest::header::REFERER, ref_clean.as_str());
            if let Ok(ref_url) = url::Url::parse(&ref_clean) {
                let origin = ref_url.origin().ascii_serialization();
                if origin != "null" {
                    req = req.header(reqwest::header::ORIGIN, origin);
                }
            }
        }
    }

    let resp = tokio::time::timeout(std::time::Duration::from_secs(11), req.send())
        .await
        .map_err(|_| format!("{transport_label}: connect/response timeout (11s)"))?
        .map_err(|e| format!("{transport_label}: {e}"))?;

    let status_code = resp.status().as_u16();
    let content_type = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string();
    let content_length = resp
        .headers()
        .get(reqwest::header::CONTENT_LENGTH)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.trim().parse::<u64>().ok());
    let content_range = resp
        .headers()
        .get(reqwest::header::CONTENT_RANGE)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let location = if (300..400).contains(&status_code) {
        resp.headers()
            .get(reqwest::header::LOCATION)
            .and_then(|v| v.to_str().ok())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
    } else {
        None
    };

    if !(200..300).contains(&status_code) {
        return Ok(UnifiedStreamOpen {
            head: windows_host::HttpStreamHead {
                status: status_code,
                content_type,
                location,
                rx: None,
                abort: None,
            },
            content_length,
            content_range,
            transport: transport_label,
        });
    }

    let (tx, rx) = mpsc::channel::<Vec<u8>>(64);
    let task = tokio::spawn(async move {
        let mut byte_stream = resp.bytes_stream();
        while let Some(item) = byte_stream.next().await {
            match item {
                Ok(bytes) => {
                    if bytes.is_empty() {
                        continue;
                    }
                    if tx.send(bytes.to_vec()).await.is_err() {
                        break;
                    }
                }
                Err(_) => break,
            }
        }
    });

    let abort_handle = windows_host::StreamAbortHandle::new(move || {
        task.abort();
    });

    Ok(UnifiedStreamOpen {
        head: windows_host::HttpStreamHead {
            status: status_code,
            content_type,
            location,
            rx: Some(rx),
            abort: Some(abort_handle),
        },
        content_length,
        content_range,
        transport: transport_label,
    })
}

/// 3-tier resilient stream opener for Desktop Windows:
/// 1) reqwest (rustls + Windows native roots, HTTP/2+1.1, auto gzip/deflate/br)
/// 2) reqwest HTTP/1.1-only fallback (recovers broken HTTP/2 CDNs & pooled GOAWAY resets)
/// 3) Windows native WinINet/Schannel fallback (honors Windows system proxy/VPN/TLS CAs)
async fn open_stream_hop_resilient(
    target: &url::Url,
    custom_ua: Option<&str>,
    custom_referer: Option<&str>,
    byte_range: Option<&str>,
) -> Result<UnifiedStreamOpen, String> {
    match open_stream_hop_reqwest(
        koora_http_client(),
        "reqwest-h2",
        target,
        custom_ua,
        custom_referer,
        byte_range,
    )
    .await
    {
        Ok(opened) => return Ok(opened),
        Err(err1) => {
            if let Ok(opened) = open_stream_hop_reqwest(
                koora_http1_client(),
                "reqwest-h1",
                target,
                custom_ua,
                custom_referer,
                byte_range,
            )
            .await
            {
                return Ok(opened);
            }

            if windows_host::is_supported_platform() && byte_range.is_none() {
                let target_s = target.as_str().to_string();
                let ua_s = custom_ua.map(|s| s.to_string());
                let ref_s = custom_referer.map(|s| s.to_string());
                if let Ok(Ok(head)) = tokio::task::spawn_blocking(move || {
                    windows_host::http_open_stream_hop(
                        &target_s,
                        ua_s.as_deref(),
                        ref_s.as_deref(),
                    )
                })
                .await
                {
                    return Ok(UnifiedStreamOpen {
                        head,
                        content_length: None,
                        content_range: None,
                        transport: "win-schannel",
                    });
                }
            }
            Err(err1)
        }
    }
}

async fn open_stream_hop_unified(
    target: &url::Url,
    custom_ua: Option<&str>,
    custom_referer: Option<&str>,
) -> Result<windows_host::HttpStreamHead, String> {
    open_stream_hop_resilient(target, custom_ua, custom_referer, None)
        .await
        .map(|o| o.head)
}

async fn open_validated_stream_with_redirects(
    initial_url: &url::Url,
    custom_ua: Option<&str>,
    custom_referer: Option<&str>,
    byte_range: Option<&str>,
) -> Result<(url::Url, UnifiedStreamOpen), (StatusCode, String, String)> {
    let mut current_url = initial_url.clone();
    for _ in 0..6 {
        let opened = match open_stream_hop_resilient(
            &current_url,
            custom_ua,
            custom_referer,
            byte_range,
        )
        .await
        {
            Ok(o) => o,
            Err(err_detail) => {
                return Err((
                    StatusCode::BAD_GATEWAY,
                    "Upstream stream request failed".to_string(),
                    err_detail,
                ));
            }
        };

        if (300..400).contains(&opened.head.status) {
            let Some(loc) = opened.head.location.as_deref() else {
                return Err((
                    StatusCode::BAD_GATEWAY,
                    "Invalid redirect from stream server".to_string(),
                    format!("HTTP {} missing Location header", opened.head.status),
                ));
            };
            let Ok(joined) = current_url.join(loc) else {
                return Err((
                    StatusCode::BAD_GATEWAY,
                    "Malformed redirect from stream server".to_string(),
                    format!("Could not resolve redirect Location: {loc}"),
                ));
            };
            let Some(validated) = validate_public_stream_url(joined.as_str()).await else {
                return Err((
                    StatusCode::FORBIDDEN,
                    "Blocked redirect target".to_string(),
                    "Redirect target resolved to private or invalid address".to_string(),
                ));
            };
            current_url = validated;
            continue;
        }

        return Ok((current_url, opened));
    }

    Err((
        StatusCode::BAD_GATEWAY,
        "Too many redirects".to_string(),
        "Exceeded 6 redirect hops".to_string(),
    ))
}

struct BufferedHlsAsset {
    final_url: url::Url,
    status: u16,
    content_type: String,
    content_range: Option<String>,
    body: Vec<u8>,
    transport: &'static str,
}

async fn fetch_finite_hop_reqwest(
    client: &reqwest::Client,
    transport_label: &'static str,
    target: &url::Url,
    custom_ua: Option<&str>,
    custom_referer: Option<&str>,
    byte_range: Option<&str>,
) -> Result<(u16, String, Option<String>, Option<String>, Vec<u8>), String> {
    const MAX_FINITE_BYTES: usize = 24 * 1024 * 1024;
    let ua = custom_ua
        .map(|s| s.replace(['\r', '\n'], "").trim().chars().take(240).collect::<String>())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| default_koora_ua_for_url(target.as_str()).to_string());

    let path_low = target.path().to_ascii_lowercase();
    let is_playlist_url = path_low.ends_with(".m3u8") || path_low.ends_with(".m3u");
    let is_binary_media = !is_playlist_url
        && (path_low.ends_with(".ts")
            || path_low.ends_with(".m4s")
            || path_low.ends_with(".mp4")
            || path_low.ends_with(".aac")
            || path_low.ends_with(".key"));

    let mut req = client
        .get(target.as_str())
        .header(reqwest::header::USER_AGENT, ua)
        .header(reqwest::header::ACCEPT, "*/*");

    if is_binary_media {
        req = req.header(reqwest::header::ACCEPT_ENCODING, "identity");
    }
    if let Some(rng) = byte_range {
        req = req.header(reqwest::header::RANGE, rng);
    }
    if let Some(raw_ref) = custom_referer {
        let ref_clean = raw_ref
            .replace(['\r', '\n'], "")
            .trim()
            .chars()
            .take(512)
            .collect::<String>();
        let ref_lower = ref_clean.to_ascii_lowercase();
        if !ref_clean.is_empty()
            && (ref_lower.starts_with("http://") || ref_lower.starts_with("https://"))
        {
            req = req.header(reqwest::header::REFERER, ref_clean.as_str());
            if let Ok(ref_url) = url::Url::parse(&ref_clean) {
                let origin = ref_url.origin().ascii_serialization();
                if origin != "null" {
                    req = req.header(reqwest::header::ORIGIN, origin);
                }
            }
        }
    }

    let resp = tokio::time::timeout(std::time::Duration::from_secs(11), req.send())
        .await
        .map_err(|_| format!("{transport_label}: connect/header timeout (11s)"))?
        .map_err(|e| format!("{transport_label}: {e}"))?;

    let status_code = resp.status().as_u16();
    let content_type = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string();
    let content_length = resp
        .headers()
        .get(reqwest::header::CONTENT_LENGTH)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.trim().parse::<u64>().ok());
    let content_range = resp
        .headers()
        .get(reqwest::header::CONTENT_RANGE)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let location = if (300..400).contains(&status_code) {
        resp.headers()
            .get(reqwest::header::LOCATION)
            .and_then(|v| v.to_str().ok())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
    } else {
        None
    };

    if !(200..300).contains(&status_code) {
        return Ok((status_code, content_type, content_range, location, Vec::new()));
    }

    if let Some(cl) = content_length {
        if cl as usize > MAX_FINITE_BYTES {
            return Err(format!("{transport_label}: segment exceeds 24 MB cap ({cl} bytes)"));
        }
    }

    let bytes = tokio::time::timeout(std::time::Duration::from_secs(16), resp.bytes())
        .await
        .map_err(|_| format!("{transport_label}: body read timeout (16s)"))?
        .map_err(|e| format!("{transport_label}: body read failed ({e})"))?;

    if bytes.len() > MAX_FINITE_BYTES {
        return Err(format!("{transport_label}: segment body exceeded 24 MB cap"));
    }
    if let Some(cl) = content_length {
        if bytes.len() as u64 != cl {
            return Err(format!(
                "{transport_label}: truncated body ({} of {} bytes)",
                bytes.len(),
                cl
            ));
        }
    }

    Ok((status_code, content_type, content_range, location, bytes.to_vec()))
}

async fn fetch_finite_hop_win_schannel(
    target: &url::Url,
    custom_ua: Option<&str>,
    custom_referer: Option<&str>,
) -> Result<(u16, String, Option<String>, Vec<u8>), String> {
    const MAX_FINITE_BYTES: usize = 24 * 1024 * 1024;
    let target_s = target.as_str().to_string();
    let ua_s = custom_ua.map(|s| s.to_string());
    let ref_s = custom_referer.map(|s| s.to_string());
    let mut head = tokio::task::spawn_blocking(move || {
        windows_host::http_open_stream_hop(&target_s, ua_s.as_deref(), ref_s.as_deref())
    })
    .await
    .map_err(|e| format!("win-schannel: task join error ({e})"))?
    .map_err(|e| format!("win-schannel: {e}"))?;

    let status = head.status;
    let ct = head.content_type;
    let loc = head.location;
    if !(200..300).contains(&status) {
        return Ok((status, ct, loc, Vec::new()));
    }
    let Some(mut rx) = head.rx.take() else {
        return Err("win-schannel: empty stream body".to_string());
    };
    let mut buf = Vec::new();
    loop {
        match tokio::time::timeout(std::time::Duration::from_secs(12), rx.recv()).await {
            Ok(Some(chunk)) => {
                if buf.len().saturating_add(chunk.len()) > MAX_FINITE_BYTES {
                    return Err("win-schannel: segment exceeded 24 MB cap".to_string());
                }
                buf.extend_from_slice(&chunk);
            }
            Ok(None) => break,
            Err(_) => return Err("win-schannel: body chunk timeout (12s)".to_string()),
        }
    }
    if let Some(mut h) = head.abort.take() {
        h.abort();
    }
    if buf.is_empty() {
        return Err("win-schannel: 0-byte response body".to_string());
    }
    Ok((status, ct, loc, buf))
}

/// Full-body 3-tier resilient downloader for finite HLS playlists & segments (.m3u8, .ts, .m4s, .aac, .key).
/// Because the complete payload is verified BEFORE sending HTTP 200 to WebView2, mid-stream HTTP/2 resets
/// or Akamai/Redge TCP drops automatically fail over (HTTP/1.1 -> HTTP/2 -> Windows Schannel) and NEVER
/// trigger ERR_CONTENT_LENGTH_MISMATCH / hls.js fragLoadError (HTTP status 0)!
async fn fetch_finite_hls_asset_resilient(
    initial_url: &url::Url,
    custom_ua: Option<&str>,
    custom_referer: Option<&str>,
    byte_range: Option<&str>,
) -> Result<BufferedHlsAsset, (StatusCode, String, String)> {
    let mut current_url = initial_url.clone();
    for _ in 0..6 {
        let attempt: Result<(u16, String, Option<String>, Option<String>, Vec<u8>, &'static str), String> =
            match fetch_finite_hop_reqwest(
                koora_http1_client(),
                "reqwest-h1",
                &current_url,
                custom_ua,
                custom_referer,
                byte_range,
            )
            .await
            {
                Ok(ok) => Ok((ok.0, ok.1, ok.2, ok.3, ok.4, "reqwest-h1")),
                Err(e1) => match fetch_finite_hop_reqwest(
                    koora_http_client(),
                    "reqwest-h2",
                    &current_url,
                    custom_ua,
                    custom_referer,
                    byte_range,
                )
                .await
                {
                    Ok(ok) => Ok((ok.0, ok.1, ok.2, ok.3, ok.4, "reqwest-h2")),
                    Err(e2) => {
                        let combined = format!("{e1} | {e2}");
                        if windows_host::is_supported_platform() && byte_range.is_none() {
                            match fetch_finite_hop_win_schannel(
                                &current_url,
                                custom_ua,
                                custom_referer,
                            )
                            .await
                            {
                                Ok((st, ct, loc, body)) => {
                                    Ok((st, ct, None, loc, body, "win-schannel"))
                                }
                                Err(e3) => Err(format!("{combined} | {e3}")),
                            }
                        } else {
                            Err(combined)
                        }
                    }
                },
            };

        let (status, content_type, content_range, location, body, transport) = match attempt {
            Ok(v) => v,
            Err(last_err) => {
                return Err((
                    StatusCode::BAD_GATEWAY,
                    "Upstream HLS segment failed across all transports".to_string(),
                    last_err,
                ));
            }
        };

        if (300..400).contains(&status) {
            let Some(loc) = location.as_deref() else {
                return Err((
                    StatusCode::BAD_GATEWAY,
                    "Invalid redirect from stream server".to_string(),
                    format!("HTTP {status} missing Location header"),
                ));
            };
            let Ok(joined) = current_url.join(loc) else {
                return Err((
                    StatusCode::BAD_GATEWAY,
                    "Malformed redirect from stream server".to_string(),
                    format!("Could not resolve redirect Location: {loc}"),
                ));
            };
            let Some(validated) = validate_public_stream_url(joined.as_str()).await else {
                return Err((
                    StatusCode::FORBIDDEN,
                    "Blocked redirect target".to_string(),
                    "Redirect target resolved to private or invalid address".to_string(),
                ));
            };
            current_url = validated;
            continue;
        }

        return Ok(BufferedHlsAsset {
            final_url: current_url,
            status,
            content_type,
            content_range,
            body,
            transport,
        });
    }

    Err((
        StatusCode::BAD_GATEWAY,
        "Too many redirects".to_string(),
        "Exceeded 6 redirect hops".to_string(),
    ))
}

fn proxy_error_response(
    status: StatusCode,
    error: &str,
    detail: &str,
    host: &str,
    upstream_status: u16,
) -> Response {
    let safe_hdr_detail: String = detail
        .replace(['\r', '\n'], " ")
        .chars()
        .take(220)
        .collect();
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, "application/json")
        .header(header::CACHE_CONTROL, "no-store")
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .header(
            header::ACCESS_CONTROL_EXPOSE_HEADERS,
            "X-Koora-Proxy-Error, X-Koora-Upstream-Status, X-Koora-Transport",
        )
        .header("X-Koora-Proxy-Error", safe_hdr_detail)
        .header("X-Koora-Upstream-Status", upstream_status.to_string())
        .body(axum::body::Body::from(
            json!({
                "ok": false,
                "error": error,
                "detail": detail,
                "upstreamHost": host,
                "status": upstream_status,
            })
            .to_string(),
        ))
        .unwrap_or_else(|_| status.into_response())
}

async fn api_koora_proxy(
    headers: HeaderMap,
    Query(params): Query<HashMap<String, String>>,
) -> Response {
    let raw_target = params.get("url").map(|s| s.trim()).unwrap_or("");
    let parsed_host = url::Url::parse(raw_target)
        .ok()
        .and_then(|u| u.host_str().map(|h| h.to_string()))
        .unwrap_or_default();
    let Some(initial_url) = validate_public_stream_url(raw_target).await else {
        return proxy_error_response(
            StatusCode::BAD_REQUEST,
            "Invalid or blocked stream URL",
            "URL failed validation or DNS resolved a private/unreachable address",
            &parsed_host,
            400,
        );
    };

    let custom_ua: Option<String> = params
        .get("ua")
        .map(|s| s.replace(['\r', '\n'], "").trim().chars().take(240).collect::<String>())
        .filter(|s| !s.is_empty());
    let custom_referer: Option<String> = params
        .get("referer")
        .map(|s| s.replace(['\r', '\n'], "").trim().chars().take(512).collect::<String>())
        .filter(|s| {
            let lower = s.to_ascii_lowercase();
            lower.starts_with("http://") || lower.starts_with("https://")
        });
    let want_transcode = params
        .get("transcode")
        .map(|s| s.eq_ignore_ascii_case("h264") || s == "1" || s.eq_ignore_ascii_case("true"))
        .unwrap_or(false);
    let byte_range = sanitize_byte_range_header(
        headers
            .get(header::RANGE)
            .and_then(|v| v.to_str().ok()),
    );

    let slot_key = mac_slot_key(&initial_url);
    release_mac_slot_before_open(slot_key.as_deref()).await;

    if want_transcode {
        if !windows_host::has_local_transcoder() {
            return proxy_error_response(
                StatusCode::NOT_IMPLEMENTED,
                "No local FFmpeg or VLC transcoder available on PC",
                "Install FFmpeg or VLC to enable local H.264 transcoding",
                &parsed_host,
                501,
            );
        }
        let target_str = initial_url.as_str().to_string();
        let ua_arg = custom_ua.clone();
        let ref_arg = custom_referer.clone();
        let spawned = tokio::task::spawn_blocking(move || {
            windows_host::spawn_h264_transcode_stream(
                &target_str,
                ua_arg.as_deref(),
                ref_arg.as_deref(),
            )
        })
        .await;

        if let Ok(Ok((rx, abort_handle))) = spawned {
            let shared_abort = Arc::new(std::sync::Mutex::new(Some(abort_handle)));
            let slot_abort = shared_abort.clone();
            register_mac_slot_handle(
                slot_key.as_deref(),
                windows_host::StreamAbortHandle::new(move || {
                    if let Ok(mut g) = slot_abort.lock() {
                        if let Some(mut h) = g.take() {
                            h.abort();
                        }
                    }
                }),
            );
            let stream_guard = windows_host::StreamAbortHandle::new(move || {
                if let Ok(mut g) = shared_abort.lock() {
                    if let Some(mut h) = g.take() {
                        h.abort();
                    }
                }
            });
            let byte_stream =
                futures_util::stream::unfold((rx, stream_guard), |(mut stream_rx, guard)| async move {
                    stream_rx.recv().await.map(|chunk| {
                        (
                            Ok::<axum::body::Bytes, std::io::Error>(axum::body::Bytes::from(chunk)),
                            (stream_rx, guard),
                        )
                    })
                });
            return Response::builder()
                .status(StatusCode::OK)
                .header(header::CONTENT_TYPE, "video/mp2t")
                .header(header::CACHE_CONTROL, "no-store")
                .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                .header(
                    header::ACCESS_CONTROL_EXPOSE_HEADERS,
                    "X-Koora-Local-Transcoder, X-Koora-Transcoded, X-Koora-Transport",
                )
                .header("X-Content-Type-Options", "nosniff")
                .header("X-Koora-Transcoded", "h264")
                .header("X-Koora-Transport", "local-transcode")
                .body(axum::body::Body::from_stream(byte_stream))
                .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response());
        }
        return proxy_error_response(
            StatusCode::BAD_GATEWAY,
            "Failed to spawn local H.264 transcoder",
            "Local transcoder process exited before opening stream",
            &parsed_host,
            502,
        );
    }

    let is_hls_child = params.get("hls").map(|s| s == "1").unwrap_or(false);
    let init_path_low = initial_url.path().to_ascii_lowercase();
    let init_query_low = initial_url.query().unwrap_or("").to_ascii_lowercase();
    let is_finite_hls_request = is_hls_child
        || init_path_low.ends_with(".m3u8")
        || init_path_low.ends_with(".m3u")
        || init_path_low.ends_with(".m4s")
        || init_path_low.ends_with(".aac")
        || init_path_low.ends_with(".key")
        || init_path_low.ends_with(".vtt")
        || init_path_low.contains("fragment")
        || init_path_low.contains("chunk")
        || init_path_low.contains("seg")
        || init_path_low.contains("seq=")
        || init_path_low.contains("begin=")
        || init_path_low.contains("dur=")
        || init_path_low.contains("/hls")
        || init_path_low.contains("hls_")
        || init_query_low.contains("starttime=");

    if is_finite_hls_request {
        let asset = match fetch_finite_hls_asset_resilient(
            &initial_url,
            custom_ua.as_deref(),
            custom_referer.as_deref(),
            byte_range.as_deref(),
        )
        .await
        {
            Ok(a) => a,
            Err((status, err, detail)) => {
                return proxy_error_response(status, &err, &detail, &parsed_host, status.as_u16());
            }
        };

        let active_host = asset.final_url.host_str().unwrap_or(&parsed_host).to_string();
        if asset.status < 200 || asset.status >= 300 {
            let code = StatusCode::from_u16(asset.status).unwrap_or(StatusCode::BAD_GATEWAY);
            return proxy_error_response(
                code,
                "Upstream HLS asset unavailable",
                &format!("Upstream server returned HTTP {} via {}", asset.status, asset.transport),
                &active_host,
                asset.status,
            );
        }

        let ct_lower = asset.content_type.to_ascii_lowercase();
        let path_lower = asset.final_url.path().to_ascii_lowercase();
        let explicitly_binary = path_lower.ends_with(".ts")
            || path_lower.ends_with(".m4s")
            || path_lower.ends_with(".mp4")
            || path_lower.ends_with(".aac")
            || path_lower.ends_with(".key");

        if !explicitly_binary {
            if let Ok(text) = std::str::from_utf8(&asset.body) {
                let cleaned = text.trim_start_matches('\u{feff}');
                if cleaned.trim_start().starts_with("#EXTM3U") {
                    let rewritten = rewrite_hls_manifest(
                        cleaned,
                        &asset.final_url,
                        custom_ua.as_deref(),
                        custom_referer.as_deref(),
                    );
                    return Response::builder()
                        .status(StatusCode::OK)
                        .header(header::CONTENT_TYPE, "application/vnd.apple.mpegurl; charset=utf-8")
                        .header(header::CACHE_CONTROL, "no-store")
                        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                        .header(
                            header::ACCESS_CONTROL_EXPOSE_HEADERS,
                            "X-Koora-Transport, X-Koora-Proxy-Error",
                        )
                        .header("X-Content-Type-Options", "nosniff")
                        .header("X-Koora-Transport", asset.transport)
                        .body(axum::body::Body::from(rewritten))
                        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response());
                }
            }
        }

        let fallback_ct = if path_lower.ends_with(".ts") || ct_lower.contains("mp2t") {
            "video/mp2t"
        } else if path_lower.ends_with(".m4s") || path_lower.ends_with(".mp4") {
            "video/mp4"
        } else if path_lower.ends_with(".aac") {
            "audio/aac"
        } else if path_lower.ends_with(".key") {
            "application/octet-stream"
        } else {
            "application/octet-stream"
        };
        let final_ct = if asset.content_type.is_empty()
            || (path_lower.ends_with(".ts") && ct_lower.contains("octet-stream"))
        {
            fallback_ct.to_string()
        } else {
            asset.content_type
        };
        let resp_status = if asset.status == 206 {
            StatusCode::PARTIAL_CONTENT
        } else {
            StatusCode::OK
        };
        let mut builder = Response::builder()
            .status(resp_status)
            .header(header::CONTENT_TYPE, final_ct)
            .header(header::CACHE_CONTROL, "no-store")
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
            .header(
                header::ACCESS_CONTROL_EXPOSE_HEADERS,
                "X-Koora-Transport, X-Koora-Proxy-Error, Content-Range, Accept-Ranges",
            )
            .header("X-Content-Type-Options", "nosniff")
            .header("X-Koora-Transport", asset.transport);
        if let Some(cr) = asset.content_range {
            builder = builder.header(header::CONTENT_RANGE, cr);
        }
        return builder
            .body(axum::body::Body::from(asset.body))
            .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response());
    }

    let (current_url, mut opened) = match open_validated_stream_with_redirects(
        &initial_url,
        custom_ua.as_deref(),
        custom_referer.as_deref(),
        byte_range.as_deref(),
    )
    .await
    {
        Ok(pair) => pair,
        Err((status, err, detail)) => {
            return proxy_error_response(status, &err, &detail, &parsed_host, status.as_u16());
        }
    };

    let active_host = current_url.host_str().unwrap_or(&parsed_host).to_string();
    if opened.head.status < 200 || opened.head.status >= 300 {
        let code = StatusCode::from_u16(opened.head.status).unwrap_or(StatusCode::BAD_GATEWAY);
        return proxy_error_response(
            code,
            "Upstream stream unavailable",
            &format!("Upstream server returned HTTP {} via {}", opened.head.status, opened.transport),
            &active_host,
            opened.head.status,
        );
    }

    let Some(mut rx) = opened.head.rx.take() else {
        return proxy_error_response(
            StatusCode::BAD_GATEWAY,
            "Empty upstream response",
            "Upstream returned 2xx without a readable stream body",
            &active_host,
            502,
        );
    };
    let mut head_abort = opened.head.abort.take();

    let ct_lower = opened.head.content_type.to_ascii_lowercase();
    let path_lower = current_url.path().to_ascii_lowercase();
    let query_lower = current_url.query().unwrap_or("").to_ascii_lowercase();
    let explicitly_ts = path_lower.ends_with(".ts")
        || query_lower.contains("extension=ts")
        || query_lower.contains("output=ts");
    let mut looks_like_playlist = !explicitly_ts
        && (ct_lower.contains("mpegurl")
            || path_lower.ends_with(".m3u8")
            || path_lower.ends_with(".m3u"));

    // Peek first chunk so content-sniffing catches HLS manifests served as text/plain or octet-stream
    let first_chunk = rx.recv().await;
    if !looks_like_playlist && !explicitly_ts {
        if let Some(ref fc) = first_chunk {
            let probe = &fc[..fc.len().min(64)];
            if let Ok(s) = std::str::from_utf8(probe) {
                if s.trim_start_matches('\u{feff}').trim_start().starts_with("#EXTM3U") {
                    looks_like_playlist = true;
                }
            }
        }
    }

    if looks_like_playlist {
        let mut buf = Vec::new();
        if let Some(fc) = first_chunk {
            buf.extend_from_slice(&fc);
        }
        let mut exceeded = buf.len() > 4 * 1024 * 1024;
        while !exceeded {
            match rx.recv().await {
                Some(chunk) => {
                    if buf.len().saturating_add(chunk.len()) > 4 * 1024 * 1024 {
                        exceeded = true;
                        break;
                    }
                    buf.extend_from_slice(&chunk);
                }
                None => break,
            }
        }
        if !exceeded {
            if let Some(mut h) = head_abort.take() {
                h.abort();
            }
            if let Ok(text) = std::str::from_utf8(&buf) {
                let cleaned = text.trim_start_matches('\u{feff}');
                if cleaned.trim_start().starts_with("#EXTM3U") {
                    let rewritten = rewrite_hls_manifest(
                        cleaned,
                        &current_url,
                        custom_ua.as_deref(),
                        custom_referer.as_deref(),
                    );
                    return Response::builder()
                        .status(StatusCode::OK)
                        .header(header::CONTENT_TYPE, "application/vnd.apple.mpegurl; charset=utf-8")
                        .header(header::CACHE_CONTROL, "no-store")
                        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                        .header(
                            header::ACCESS_CONTROL_EXPOSE_HEADERS,
                            "X-Koora-Transport, X-Koora-Proxy-Error",
                        )
                        .header("X-Content-Type-Options", "nosniff")
                        .header("X-Koora-Transport", opened.transport)
                        .body(axum::body::Body::from(rewritten))
                        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response());
                }
            }
            return Response::builder()
                .status(StatusCode::OK)
                .header(
                    header::CONTENT_TYPE,
                    if opened.head.content_type.is_empty() {
                        "application/octet-stream".to_string()
                    } else {
                        opened.head.content_type
                    },
                )
                .header(header::CACHE_CONTROL, "no-store")
                .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                .header("X-Content-Type-Options", "nosniff")
                .header("X-Koora-Transport", opened.transport)
                .body(axum::body::Body::from(buf))
                .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response());
        }
        return proxy_error_response(
            StatusCode::BAD_GATEWAY,
            "Manifest too large",
            "Upstream playlist exceeded 4 MB limit",
            &active_host,
            502,
        );
    }

    let is_ts_stream = explicitly_ts || ct_lower.contains("mp2t") || path_lower.contains("/live/");
    let fallback_ct = if is_ts_stream {
        "video/mp2t"
    } else if path_lower.ends_with(".m4s") || path_lower.ends_with(".mp4") {
        "video/mp4"
    } else if path_lower.ends_with(".aac") {
        "audio/aac"
    } else {
        "video/mp2t"
    };
    let final_ct = if opened.head.content_type.is_empty()
        || (explicitly_ts && ct_lower.contains("octet-stream"))
    {
        fallback_ct.to_string()
    } else {
        opened.head.content_type.clone()
    };

    // Continuous live MPEG-TS streams (infinite, no finite Content-Length, not a finite HLS .ts fragment)
    // get seamless proxy-side reconnect + 188-byte PTS continuity stitching so upstream drops NEVER
    // kill the client MediaSource, NEVER replay old buffered seconds, and NEVER jump scenes!
    let looks_like_hls_segment = is_hls_child
        || path_lower.contains("fragment")
        || path_lower.contains("chunk")
        || path_lower.contains("seg")
        || path_lower.contains("seq=")
        || path_lower.contains("begin=")
        || path_lower.contains("dur=")
        || path_lower.contains("/hls")
        || path_lower.contains("hls_")
        || query_lower.contains("starttime=");
    let is_continuous_live_ts = is_ts_stream
        && opened.content_length.is_none()
        && byte_range.is_none()
        && !looks_like_hls_segment
        && (query_lower.contains("extension=ts")
            || query_lower.contains("output=ts")
            || path_lower.contains("play/live.php")
            || path_lower.ends_with(".ts")
            || ct_lower.contains("mp2t"));

    let resp_status = if opened.head.status == 206 {
        StatusCode::PARTIAL_CONTENT
    } else {
        StatusCode::OK
    };

    if is_continuous_live_ts {
        let (out_tx, out_rx) = mpsc::channel::<Vec<u8>>(64);
        let shared_abort = Arc::new(std::sync::Mutex::new(head_abort));
        let pump_abort = shared_abort.clone();
        let reconnect_url = initial_url.clone();
        let reconnect_ua = custom_ua.clone();
        let reconnect_ref = custom_referer.clone();
        let is_mac_slot = slot_key.is_some();

        let pump_task = tokio::spawn(async move {
            let mut stitch = MpegTsStitchState::new();
            let mut active_rx = rx;
            let mut pending_first = first_chunk;
            let mut reconnects: u32 = 0;

            loop {
                if let Some(fc) = pending_first.take() {
                    let stitched = stitch.process_chunk(&fc);
                    if !stitched.is_empty() && out_tx.send(stitched).await.is_err() {
                        break;
                    }
                }

                let stalled_or_eof = loop {
                    match tokio::time::timeout(
                        std::time::Duration::from_secs(7),
                        active_rx.recv(),
                    )
                    .await
                    {
                        Ok(Some(chunk)) => {
                            let stitched = stitch.process_chunk(&chunk);
                            if !stitched.is_empty() && out_tx.send(stitched).await.is_err() {
                                return;
                            }
                        }
                        Ok(None) | Err(_) => {
                            break true;
                        }
                    }
                };

                if out_tx.is_closed() || !stalled_or_eof || reconnects >= 24 {
                    break;
                }

                // Tear down the dead upstream socket cleanly before opening the stitched continuation
                if let Ok(mut g) = pump_abort.lock() {
                    if let Some(mut h) = g.take() {
                        h.abort();
                    }
                }

                reconnects += 1;
                tokio::time::sleep(std::time::Duration::from_millis(if is_mac_slot {
                    200
                } else {
                    90
                }))
                .await;

                if out_tx.is_closed() {
                    break;
                }

                let Ok((_next_url, mut next_open)) = open_validated_stream_with_redirects(
                    &reconnect_url,
                    reconnect_ua.as_deref(),
                    reconnect_ref.as_deref(),
                    None,
                )
                .await
                else {
                    break;
                };

                if !(200..300).contains(&next_open.head.status) {
                    break;
                }
                let Some(next_rx) = next_open.head.rx.take() else {
                    break;
                };
                if let Ok(mut g) = pump_abort.lock() {
                    *g = next_open.head.abort.take();
                }
                stitch.begin_reconnect_stitch();
                active_rx = next_rx;
            }

            if let Ok(mut g) = pump_abort.lock() {
                if let Some(mut h) = g.take() {
                    h.abort();
                }
            }
        });

        let task_abort_shared = Arc::new(std::sync::Mutex::new(Some(
            windows_host::StreamAbortHandle::new(move || {
                pump_task.abort();
                if let Ok(mut g) = shared_abort.lock() {
                    if let Some(mut h) = g.take() {
                        h.abort();
                    }
                }
            }),
        )));
        let slot_abort = task_abort_shared.clone();
        register_mac_slot_handle(
            slot_key.as_deref(),
            windows_host::StreamAbortHandle::new(move || {
                if let Ok(mut g) = slot_abort.lock() {
                    if let Some(mut h) = g.take() {
                        h.abort();
                    }
                }
            }),
        );
        let stream_guard = windows_host::StreamAbortHandle::new(move || {
            if let Ok(mut g) = task_abort_shared.lock() {
                if let Some(mut h) = g.take() {
                    h.abort();
                }
            }
        });

        let byte_stream =
            futures_util::stream::unfold((out_rx, stream_guard), |(mut stream_rx, guard)| async move {
                stream_rx.recv().await.map(|chunk| {
                    (
                        Ok::<axum::body::Bytes, std::io::Error>(axum::body::Bytes::from(chunk)),
                        (stream_rx, guard),
                    )
                })
            });

        return Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, final_ct)
            .header(header::CACHE_CONTROL, "no-store")
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
            .header(
                header::ACCESS_CONTROL_EXPOSE_HEADERS,
                "X-Koora-Local-Transcoder, X-Koora-Transcoded, X-Koora-Transport, X-Koora-Stitch",
            )
            .header("X-Content-Type-Options", "nosniff")
            .header("X-Koora-Transport", opened.transport)
            .header("X-Koora-Stitch", "pts-v1")
            .header(
                "X-Koora-Local-Transcoder",
                if windows_host::has_local_transcoder() { "1" } else { "0" },
            )
            .body(axum::body::Body::from_stream(byte_stream))
            .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response());
    }

    let shared_abort = Arc::new(std::sync::Mutex::new(head_abort));
    let slot_abort = shared_abort.clone();
    register_mac_slot_handle(
        slot_key.as_deref(),
        windows_host::StreamAbortHandle::new(move || {
            if let Ok(mut g) = slot_abort.lock() {
                if let Some(mut h) = g.take() {
                    h.abort();
                }
            }
        }),
    );
    let stream_guard = windows_host::StreamAbortHandle::new(move || {
        if let Ok(mut g) = shared_abort.lock() {
            if let Some(mut h) = g.take() {
                h.abort();
            }
        }
    });

    let byte_stream = futures_util::stream::unfold(
        (first_chunk, rx, stream_guard),
        |(mut pending_first, mut stream_rx, guard)| async move {
            if let Some(fc) = pending_first.take() {
                return Some((
                    Ok::<axum::body::Bytes, std::io::Error>(axum::body::Bytes::from(fc)),
                    (None, stream_rx, guard),
                ));
            }
            stream_rx.recv().await.map(|chunk| {
                (
                    Ok::<axum::body::Bytes, std::io::Error>(axum::body::Bytes::from(chunk)),
                    (None, stream_rx, guard),
                )
            })
        },
    );

    let mut builder = Response::builder()
        .status(resp_status)
        .header(header::CONTENT_TYPE, final_ct)
        .header(header::CACHE_CONTROL, "no-store")
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .header(
            header::ACCESS_CONTROL_EXPOSE_HEADERS,
            "X-Koora-Local-Transcoder, X-Koora-Transcoded, X-Koora-Transport, Content-Range, Accept-Ranges",
        )
        .header("X-Content-Type-Options", "nosniff")
        .header("X-Koora-Transport", opened.transport)
        .header(
            "X-Koora-Local-Transcoder",
            if windows_host::has_local_transcoder() { "1" } else { "0" },
        );
    if let Some(cr) = opened.content_range {
        builder = builder.header(header::CONTENT_RANGE, cr);
    }
    builder
        .body(axum::body::Body::from_stream(byte_stream))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

async fn api_koora_probe(Query(params): Query<HashMap<String, String>>) -> Response {
    let raw_target = params.get("url").map(|s| s.trim()).unwrap_or("");
    let Some(mut current_url) = validate_public_stream_url(raw_target).await else {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "ok": false, "status": 400 })),
        )
            .into_response();
    };

    let custom_ua: Option<String> = params
        .get("ua")
        .map(|s| s.replace(['\r', '\n'], "").trim().chars().take(240).collect::<String>())
        .filter(|s| !s.is_empty());
    let custom_referer: Option<String> = params
        .get("referer")
        .map(|s| s.replace(['\r', '\n'], "").trim().chars().take(512).collect::<String>())
        .filter(|s| {
            let lower = s.to_ascii_lowercase();
            lower.starts_with("http://") || lower.starts_with("https://")
        });

    let mut ok = false;
    let mut busy = false;
    let mut status: u16 = 0;
    let mut video_codec: &'static str = "unknown";
    let mut audio_codec: &'static str = "unknown";

    for _ in 0..4 {
        let hop_res = tokio::time::timeout(
            std::time::Duration::from_millis(4500),
            open_stream_hop_unified(
                &current_url,
                custom_ua.as_deref(),
                custom_referer.as_deref(),
            ),
        )
        .await;

        let Ok(Ok(mut head)) = hop_res else {
            break;
        };

        if (300..400).contains(&head.status) {
            drop(head.abort);
            let Some(loc) = head.location.as_deref() else {
                break;
            };
            let Ok(joined) = current_url.join(loc) else {
                break;
            };
            let Some(validated) = validate_public_stream_url(joined.as_str()).await else {
                break;
            };
            current_url = validated;
            continue;
        }

        status = head.status;
        if status == 461 || status == 429 {
            busy = true;
            drop(head.abort);
            break;
        }

        let ct_lower = head.content_type.to_ascii_lowercase();
        let path_lower = current_url.path().to_ascii_lowercase();
        let is_html_error = ct_lower.contains("text/html") && !path_lower.ends_with(".html");
        if (200..300).contains(&head.status) && !is_html_error {
            // Read up to 48 KB of real media bytes to confirm the stream is genuinely alive and decode-inspectable
            let mut sample: Vec<u8> = Vec::with_capacity(32768);
            if let Some(mut rx) = head.rx.take() {
                let deadline = tokio::time::Instant::now() + std::time::Duration::from_millis(3200);
                while sample.len() < 49152 {
                    let remaining = deadline.saturating_duration_since(tokio::time::Instant::now());
                    if remaining.is_zero() {
                        break;
                    }
                    match tokio::time::timeout(remaining, rx.recv()).await {
                        Ok(Some(chunk)) => {
                            let need = 49152usize.saturating_sub(sample.len());
                            let take = chunk.len().min(need);
                            sample.extend_from_slice(&chunk[..take]);
                            if sample.len() >= 16384 {
                                break;
                            }
                        }
                        _ => break,
                    }
                }
            }
            // Immediately release upstream socket
            if let Some(mut abort) = head.abort.take() {
                abort.abort();
            }

            if !sample.is_empty() {
                if let Ok(text) = std::str::from_utf8(&sample) {
                    let trimmed = text.trim_start();
                    if trimmed.starts_with("#EXTM3U") {
                        ok = trimmed.lines().any(|l| {
                            let t = l.trim();
                            !t.is_empty() && !t.starts_with('#')
                        });
                        video_codec = "hls";
                        break;
                    }
                }
                let (valid_ts, vc, ac) = inspect_mpegts_codecs(&sample);
                if valid_ts {
                    ok = true;
                    video_codec = vc;
                    audio_codec = ac;
                } else if ct_lower.contains("video/") || ct_lower.contains("audio/") {
                    ok = sample.len() >= 512;
                }
            }
        } else if let Some(mut abort) = head.abort.take() {
            abort.abort();
        }
        break;
    }

    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "application/json")
        .header(header::CACHE_CONTROL, "no-store")
        .body(axum::body::Body::from(
            json!({
                "ok": ok,
                "busy": busy,
                "status": status,
                "videoCodec": video_codec,
                "audioCodec": audio_codec,
                "localTranscoderAvailable": windows_host::has_local_transcoder()
            })
            .to_string(),
        ))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

#[derive(Deserialize)]
struct MatchesQuery {
    date: Option<String>,
}

fn extract_espn_league_code(ev: &Value) -> String {
    if let Some(links) = ev.get("links").and_then(|v| v.as_array()) {
        for link in links {
            if let Some(href) = link.get("href").and_then(|v| v.as_str()) {
                if let Some(idx) = href.find("/soccer/") {
                    let rest = &href[idx + 8..];
                    if let Some(seg) = rest.split('/').next() {
                        let code = seg.trim().to_ascii_lowercase();
                        if !code.is_empty() && code != "match" && code != "scoreboard" && code != "all" {
                            return code;
                        }
                    }
                }
            }
        }
    }
    String::new()
}

fn friendly_league_name_from_code(code: &str) -> Option<&'static str> {
    match code {
        "eng.1" => Some("Premier League"),
        "eng.fa" => Some("FA Cup"),
        "eng.league_cup" => Some("Carabao Cup"),
        "eng.charity" => Some("Community Shield"),
        "esp.1" => Some("La Liga"),
        "esp.copa_del_rey" => Some("Copa del Rey"),
        "esp.super_cup" => Some("Supercopa de España"),
        "ger.1" => Some("Bundesliga"),
        "ger.dfb_pokal" => Some("DFB-Pokal"),
        "ger.super_cup" => Some("DFL-Supercup"),
        "ita.1" => Some("Serie A"),
        "ita.coppa_italia" => Some("Coppa Italia"),
        "ita.super_cup" => Some("Supercoppa Italiana"),
        "fra.1" => Some("Ligue 1"),
        "fra.coupe_de_france" => Some("Coupe de France"),
        "fra.super_cup" => Some("Trophée des Champions"),
        "uefa.champions" => Some("UEFA Champions League"),
        "uefa.europa" => Some("UEFA Europa League"),
        "uefa.europa.conf" => Some("UEFA Conference League"),
        "uefa.super_cup" => Some("UEFA Super Cup"),
        "uefa.euro" => Some("UEFA Euro"),
        "uefa.nations" => Some("UEFA Nations League"),
        "caf.champions" => Some("CAF Champions League"),
        "caf.confed" => Some("CAF Confederation Cup"),
        "caf.nations" => Some("Africa Cup of Nations"),
        "caf.super_cup" => Some("CAF Super Cup"),
        "afc.champions" => Some("AFC Champions League Elite"),
        "afc.cup" => Some("AFC Champions League Two"),
        "conmebol.libertadores" => Some("Copa Libertadores"),
        "conmebol.sudamericana" => Some("Copa Sudamericana"),
        "conmebol.america" => Some("Copa América"),
        "concacaf.champions" => Some("CONCACAF Champions Cup"),
        "concacaf.gold" => Some("CONCACAF Gold Cup"),
        "fifa.world" => Some("FIFA World Cup"),
        "fifa.cwc" => Some("FIFA Club World Cup"),
        "fifa.friendly" => Some("International Friendly"),
        "fifa.worldq.caf" => Some("World Cup Qualifiers CAF"),
        "fifa.worldq.uefa" => Some("World Cup Qualifiers UEFA"),
        "fifa.worldq.conmebol" => Some("World Cup Qualifiers CONMEBOL"),
        "fifa.worldq.afc" => Some("World Cup Qualifiers AFC"),
        "fifa.worldq.concacaf" => Some("World Cup Qualifiers CONCACAF"),
        "mar.1" => Some("Botola Pro Inwi"),
        _ => None,
    }
}

fn is_morocco_match(league_low: &str, home_low: &str, away_low: &str) -> bool {
    const TOKENS: &[&str] = &[
        "morocco", "maroc", "botola", "wydad", "raja", "far rabat", "as far",
        "berkane", "rsb", "fus rabat", "hassania", "agadir", "maghreb fez",
        "ittihad tanger", "olympique safi", "moghreb tetouan", "difaa",
        "touarga", "kacm", "chabab mohammedia", "coupe du trone", "throne cup",
    ];
    TOKENS.iter().any(|t| league_low.contains(t) || home_low.contains(t) || away_low.contains(t))
}

fn is_fifa_top50_team(name_low: &str) -> bool {
    const TEAMS: &[&str] = &[
        "argentina", "france", "spain", "england", "brazil", "portugal", "netherlands",
        "belgium", "italy", "germany", "uruguay", "colombia", "croatia", "morocco",
        "japan", "united states", "usa", "mexico", "switzerland", "senegal", "iran",
        "denmark", "south korea", "korea republic", "australia", "austria", "ukraine",
        "turkey", "turkiye", "ecuador", "sweden", "wales", "poland", "egypt", "serbia",
        "hungary", "canada", "nigeria", "algeria", "ivory coast", "cote d'ivoire",
        "tunisia", "cameroon", "mali", "south africa", "peru", "chile", "venezuela",
        "paraguay", "scotland", "czech", "norway", "greece", "romania", "slovakia",
        "saudi arabia", "qatar", "iraq", "uzbekistan", "russia", "panama", "costa rica",
    ];
    TEAMS.iter().any(|t| name_low == *t || name_low.starts_with(&format!("{t} ")))
}

fn is_americas_giant(name_low: &str) -> bool {
    const GIANTS: &[&str] = &[
        "boca juniors", "river plate", "flamengo", "palmeiras", "sao paulo", "são paulo",
        "corinthians", "santos", "botafogo", "fluminense", "atletico mineiro",
        "gremio", "internacional", "penarol", "peñarol", "nacional", "inter miami",
        "club america", "club américa",
    ];
    GIANTS.iter().any(|g| name_low.contains(g))
}

fn is_curated_important_match(code: &str, league: &str, home: &str, away: &str) -> bool {
    let code_low = code.to_ascii_lowercase();
    let league_low = league.to_ascii_lowercase();
    let home_low = home.to_ascii_lowercase();
    let away_low = away.to_ascii_lowercase();

    if is_morocco_match(&league_low, &home_low, &away_low) {
        return true;
    }

    const ALLOWED_CODES: &[&str] = &[
        "eng.1", "eng.fa", "eng.league_cup", "eng.charity",
        "esp.1", "esp.copa_del_rey", "esp.super_cup",
        "ger.1", "ger.dfb_pokal", "ger.super_cup",
        "ita.1", "ita.coppa_italia", "ita.super_cup",
        "fra.1", "fra.coupe_de_france", "fra.super_cup",
        "uefa.champions", "uefa.europa", "uefa.europa.conf", "uefa.super_cup",
        "uefa.euro", "uefa.nations", "uefa.worldq",
        "caf.champions", "caf.confed", "caf.nations", "caf.super_cup",
        "afc.champions", "afc.cup", "afc.asian",
        "conmebol.libertadores", "conmebol.sudamericana", "conmebol.recopa", "conmebol.america",
        "concacaf.champions", "concacaf.gold", "concacaf.nations",
        "fifa.world", "fifa.cwc", "fifa.intercontinental", "fifa.olympics",
        "fifa.worldq.caf", "fifa.worldq.uefa", "fifa.worldq.conmebol", "fifa.worldq.afc", "fifa.worldq.concacaf",
        "mar.1",
    ];
    if ALLOWED_CODES.contains(&code_low.as_str()) {
        return true;
    }

    if code_low.contains("friendly") || league_low.contains("international friendly") {
        if league_low.contains("club friendly") {
            return false;
        }
        return is_fifa_top50_team(&home_low) || is_fifa_top50_team(&away_low);
    }

    if league_low.contains("club friendly") {
        return false;
    }

    const ALLOWED_LEAGUE_SUBSTRS: &[&str] = &[
        "premier league", "la liga", "laliga", "bundesliga", "serie a", "ligue 1",
        "fa cup", "carabao cup", "efl cup", "community shield",
        "copa del rey", "supercopa", "dfb-pokal", "dfb pokal", "coppa italia", "coupe de france",
        "champions league", "europa league", "conference league", "uefa super cup",
        "caf ", "africa cup", "afcon", "afc champions", "afc cup", "asian cup",
        "libertadores", "sudamericana", "concacaf champions", "copa america", "copa américa",
        "world cup", "nations league", "uefa euro", "olympic", "arab cup", "arab club",
    ];
    let is_lower_div = league_low.contains("2. bundesliga")
        || league_low.contains("serie b")
        || league_low.contains("ligue 2")
        || league_low.contains("segunda")
        || league_low.contains("national league")
        || league_low.contains("league one")
        || league_low.contains("league two")
        || league_low.contains("championship");
    if !is_lower_div && ALLOWED_LEAGUE_SUBSTRS.iter().any(|s| league_low.contains(s)) {
        return true;
    }

    if (league_low.contains("final") || league_low.contains("copa") || league_low.contains("cup"))
        && (is_americas_giant(&home_low) || is_americas_giant(&away_low))
    {
        return true;
    }

    false
}

async fn api_koora_matches(Query(q): Query<MatchesQuery>) -> Response {
    let valid_date = q
        .date
        .as_deref()
        .map(str::trim)
        .filter(|s| s.len() == 8 && s.chars().all(|c| c.is_ascii_digit()))
        .map(str::to_string);

    let endpoints: Vec<(&'static str, String)> = [
        "all",
        "caf.champions",
        "caf.confed",
        "afc.champions",
        "conmebol.libertadores",
        "conmebol.sudamericana",
        "concacaf.champions",
        "fifa.friendly",
    ]
    .iter()
    .map(|slug| {
        let url = match valid_date {
            Some(ref d) => format!(
                "https://site.api.espn.com/apis/site/v2/sports/soccer/{}/scoreboard?dates={}",
                slug, d
            ),
            None => format!(
                "https://site.api.espn.com/apis/site/v2/sports/soccer/{}/scoreboard",
                slug
            ),
        };
        (*slug, url)
    })
    .collect();

    let mut handles = Vec::new();
    for (slug, url) in endpoints {
        handles.push(tokio::spawn(async move {
            let res = tokio::time::timeout(
                std::time::Duration::from_secs(7),
                koora_http_client()
                    .get(&url)
                    .header(reqwest::header::ACCEPT, "application/json")
                    .header(reqwest::header::USER_AGENT, "AD-Rusty/1.2")
                    .send(),
            )
            .await;
            let body = match res {
                Ok(Ok(r)) if r.status().is_success() => r.text().await.ok(),
                _ => None,
            };
            (slug, body)
        }));
    }

    // Secondary multi-source TV listing fetch (TheSportsDB daily soccer TV channels) in parallel with ESPN
    let tsdb_date = valid_date
        .as_deref()
        .map(|d| format!("{}-{}-{}", &d[0..4], &d[4..6], &d[6..8]));
    let tsdb_handle = tokio::spawn(async move {
        let Some(date_iso) = tsdb_date else {
            return Vec::<(String, String, Vec<String>)>::new();
        };
        let url = format!(
            "https://www.thesportsdb.com/api/v1/json/3/eventsday.php?d={}&s=Soccer",
            date_iso
        );
        let res = tokio::time::timeout(
            std::time::Duration::from_secs(5),
            koora_http_client()
                .get(&url)
                .header(reqwest::header::ACCEPT, "application/json")
                .header(reqwest::header::USER_AGENT, "AD-Rusty/1.2")
                .send(),
        )
        .await;
        let Ok(Ok(r)) = res else {
            return Vec::new();
        };
        if !r.status().is_success() {
            return Vec::new();
        }
        let Ok(raw) = r.text().await else {
            return Vec::new();
        };
        let Ok(parsed) = serde_json::from_str::<Value>(&raw) else {
            return Vec::new();
        };
        let Some(events) = parsed.get("events").and_then(|v| v.as_array()) else {
            return Vec::new();
        };
        let mut out = Vec::new();
        for ev in events {
            let home = ev.get("strHomeTeam").and_then(|v| v.as_str()).unwrap_or("").trim();
            let away = ev.get("strAwayTeam").and_then(|v| v.as_str()).unwrap_or("").trim();
            let tv_raw = ev.get("strTVStation").and_then(|v| v.as_str()).unwrap_or("").trim();
            if home.is_empty() || away.is_empty() || tv_raw.is_empty() {
                continue;
            }
            let stations: Vec<String> = tv_raw
                .split(|c| c == ',' || c == ';' || c == '/' || c == '|' || c == '\n')
                .map(|s| s.trim().to_string())
                .filter(|s| s.len() >= 2 && !s.eq_ignore_ascii_case("null") && !s.eq_ignore_ascii_case("tbd"))
                .collect();
            if !stations.is_empty() {
                out.push((home.to_lowercase(), away.to_lowercase(), stations));
            }
        }
        out
    });

    let mut seen_ids = std::collections::HashSet::<String>::new();
    let mut matches: Vec<Value> = Vec::new();

    for h in handles {
        let Ok((ep_slug, Some(raw))) = h.await else {
            continue;
        };
        let Ok(parsed) = serde_json::from_str::<Value>(&raw) else {
            continue;
        };
        let ep_league_name = parsed
            .get("leagues")
            .and_then(|v| v.as_array())
            .and_then(|a| a.first())
            .and_then(|l| l.get("name"))
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let Some(events) = parsed.get("events").and_then(|v| v.as_array()) else {
            continue;
        };
        for ev in events {
            let id = ev.get("id").and_then(|v| v.as_str()).unwrap_or("");
            if id.is_empty() || !seen_ids.insert(id.to_string()) {
                continue;
            }
            let date = ev.get("date").and_then(|v| v.as_str()).unwrap_or("");
            let comp = ev
                .get("competitions")
                .and_then(|v| v.as_array())
                .and_then(|a| a.first());
            let competitors = comp
                .and_then(|c| c.get("competitors"))
                .and_then(|v| v.as_array());
            let Some(comps) = competitors else {
                continue;
            };
            let home = comps
                .iter()
                .find(|c| c.get("homeAway").and_then(|v| v.as_str()) == Some("home"))
                .or_else(|| comps.first());
            let away = comps
                .iter()
                .find(|c| c.get("homeAway").and_then(|v| v.as_str()) == Some("away"))
                .or_else(|| comps.get(1));
            let (Some(home), Some(away)) = (home, away) else {
                continue;
            };
            let home_team = home.get("team");
            let away_team = away.get("team");
            let home_name = home_team
                .and_then(|t| t.get("shortDisplayName").or_else(|| t.get("displayName")))
                .and_then(|v| v.as_str())
                .unwrap_or("Home");
            let away_name = away_team
                .and_then(|t| t.get("shortDisplayName").or_else(|| t.get("displayName")))
                .and_then(|v| v.as_str())
                .unwrap_or("Away");

            let extracted_code = extract_espn_league_code(ev);
            let effective_code = if !extracted_code.is_empty() {
                extracted_code
            } else if ep_slug != "all" {
                ep_slug.to_string()
            } else {
                String::new()
            };

            let slug = ev
                .get("season")
                .and_then(|s| s.get("slug"))
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let formatted_slug = if slug.is_empty() || slug.eq_ignore_ascii_case("regular-season") {
                String::new()
            } else {
                slug.split('-')
                    .skip_while(|part| part.chars().all(|c| c.is_ascii_digit()))
                    .map(|w| {
                        let mut ch = w.chars();
                        match ch.next() {
                            None => String::new(),
                            Some(first) => {
                                first.to_uppercase().collect::<String>() + ch.as_str()
                            }
                        }
                    })
                    .collect::<Vec<_>>()
                    .join(" ")
            };
            let league = friendly_league_name_from_code(&effective_code)
                .map(str::to_string)
                .or_else(|| {
                    if !ep_league_name.is_empty() && ep_slug != "all" {
                        Some(ep_league_name.to_string())
                    } else if !formatted_slug.is_empty() {
                        Some(formatted_slug)
                    } else {
                        None
                    }
                })
                .unwrap_or_else(|| "Football".to_string());

            if !is_curated_important_match(&effective_code, &league, home_name, away_name) {
                continue;
            }

            let status_type = ev.get("status").and_then(|s| s.get("type"));
            let state_str = status_type
                .and_then(|t| t.get("state"))
                .and_then(|v| v.as_str())
                .unwrap_or("pre");
            let state = match state_str {
                "in" | "post" => state_str,
                _ => "pre",
            };
            let status_detail = status_type
                .and_then(|t| t.get("shortDetail"))
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let clock = ev
                .get("status")
                .and_then(|s| s.get("displayClock"))
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let mut broadcast_list: Vec<String> = Vec::new();
            let mut push_broadcaster = |raw_name: &str| {
                let clean = raw_name.trim();
                if clean.len() < 2 {
                    return;
                }
                if !broadcast_list.iter().any(|existing| existing.eq_ignore_ascii_case(clean)) {
                    broadcast_list.push(clean.to_string());
                }
            };
            if let Some(arr) = comp.and_then(|c| c.get("broadcasts")).and_then(|b| b.as_array()) {
                for b in arr {
                    if let Some(names) = b.get("names").and_then(|n| n.as_array()) {
                        for n in names {
                            if let Some(s) = n.as_str() {
                                push_broadcaster(s);
                            }
                        }
                    }
                }
            }
            if let Some(geo_arr) = comp.and_then(|c| c.get("geoBroadcasts")).and_then(|b| b.as_array()) {
                for gb in geo_arr {
                    if let Some(media) = gb.get("media") {
                        if let Some(short_name) = media.get("shortName").and_then(|v| v.as_str()) {
                            push_broadcaster(short_name);
                        }
                        if let Some(full_name) = media.get("name").and_then(|v| v.as_str()) {
                            push_broadcaster(full_name);
                        }
                    }
                }
            }
            let broadcast = broadcast_list.first().cloned().unwrap_or_default();

            matches.push(json!({
                "id": id,
                "date": date,
                "league": league,
                "state": state,
                "statusDetail": status_detail,
                "clock": clock,
                "broadcast": broadcast,
                "broadcasts": broadcast_list,
                "home": {
                    "name": home_name,
                    "logo": home_team.and_then(|t| t.get("logo")).and_then(|v| v.as_str()).unwrap_or(""),
                    "score": home.get("score").and_then(|v| v.as_str()).unwrap_or(""),
                },
                "away": {
                    "name": away_name,
                    "logo": away_team.and_then(|t| t.get("logo")).and_then(|v| v.as_str()).unwrap_or(""),
                    "score": away.get("score").and_then(|v| v.as_str()).unwrap_or(""),
                }
            }));
        }
    }

    // Merge multi-source TV station listings (beIN Sports / MENA / European channels) into matched fixtures
    let tsdb_tv = tsdb_handle.await.unwrap_or_default();
    if !tsdb_tv.is_empty() {
        let norm_team = |s: &str| -> String {
            s.to_lowercase()
                .chars()
                .map(|c| if c.is_ascii_alphanumeric() { c } else { ' ' })
                .collect::<String>()
                .split_whitespace()
                .filter(|w| !matches!(*w, "fc" | "cf" | "sc" | "ac" | "as" | "cd" | "ud" | "rc" | "club" | "de" | "the"))
                .collect::<Vec<_>>()
                .join(" ")
        };
        let teams_similar = |a: &str, b: &str| -> bool {
            let na = norm_team(a);
            let nb = norm_team(b);
            if na.len() < 3 || nb.len() < 3 {
                return false;
            }
            if na == nb || na.contains(&nb) || nb.contains(&na) {
                return true;
            }
            let wa: Vec<&str> = na.split_whitespace().filter(|w| w.len() >= 4).collect();
            let wb: Vec<&str> = nb.split_whitespace().filter(|w| w.len() >= 4).collect();
            wa.iter().any(|w| wb.contains(w))
        };

        for m in &mut matches {
            let h_name = m.get("home").and_then(|h| h.get("name")).and_then(|v| v.as_str()).unwrap_or("").to_string();
            let a_name = m.get("away").and_then(|a| a.get("name")).and_then(|v| v.as_str()).unwrap_or("").to_string();
            let mut merged: Vec<String> = m
                .get("broadcasts")
                .and_then(|v| v.as_array())
                .map(|arr| arr.iter().filter_map(|x| x.as_str().map(str::to_string)).collect())
                .unwrap_or_default();

            for (th, ta, stations) in &tsdb_tv {
                if teams_similar(&h_name, th) && teams_similar(&a_name, ta) {
                    for st in stations {
                        if !merged.iter().any(|ex| ex.eq_ignore_ascii_case(st)) {
                            merged.push(st.clone());
                        }
                    }
                }
            }
            // Prioritize verified beIN Sports (exact channel numbers first), then Arab/European broadcasters
            merged.sort_by_key(|name| {
                let low = name.to_lowercase();
                if low.contains("bein") && low.chars().any(|c| c.is_ascii_digit()) {
                    0
                } else if low.contains("bein") {
                    1
                } else if low.contains("arryadia") || low.contains("ad sports") || low.contains("abu dhabi") || low.contains("alkass") || low.contains("al kass") || low.contains("ssc") {
                    2
                } else if low.contains("sky sport") || low.contains("tnt sport") || low.contains("canal") || low.contains("dazn") || low.contains("movistar") {
                    3
                } else {
                    4
                }
            });
            if let Some(obj) = m.as_object_mut() {
                let primary = merged.first().cloned().unwrap_or_default();
                obj.insert("broadcast".to_string(), json!(primary));
                obj.insert("broadcasts".to_string(), json!(merged));
            }
        }
    }

    matches.sort_by_key(|m| match m.get("state").and_then(|v| v.as_str()).unwrap_or("pre") {
        "in" => 0,
        "pre" => 1,
        _ => 2,
    });

    Json(json!({
        "ok": !matches.is_empty(),
        "source": "espn",
        "updatedAt": now_ms(),
        "matches": matches
    }))
    .into_response()
}

#[derive(Deserialize)]
struct MatchStreamsQuery {
    home: Option<String>,
    away: Option<String>,
    league: Option<String>,
}

fn norm_arabic_and_latin(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for ch in s.chars() {
        let mapped = match ch {
            'أ' | 'إ' | 'آ' | 'ٱ' => 'ا',
            'ة' => 'ه',
            'ى' => 'ي',
            'ؤ' => 'و',
            'ئ' => 'ي',
            '\u{064B}'..='\u{065F}' | '\u{0670}' | '\u{0640}' => continue,
            '_' | '-' | '.' | '/' | '\\' | ',' | ':' | '(' | ')' | '[' | ']' | '\'' => ' ',
            other => other.to_lowercase().next().unwrap_or(other),
        };
        out.push(mapped);
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn team_arabic_aliases(eng: &str) -> Vec<String> {
    let n = norm_arabic_and_latin(eng);
    let mut out = vec![n.clone()];
    let table: &[(&str, &[&str])] = &[
        ("arsenal", &["ارسنال", "الارسنال"]),
        ("aston villa", &["استون فيلا"]),
        ("bournemouth", &["بورنموث"]),
        ("brentford", &["برينتفورد", "برنتفورد"]),
        ("brighton", &["برايتون"]),
        ("burnley", &["بيرنلي"]),
        ("chelsea", &["تشيلسي", "تشلسي"]),
        ("crystal palace", &["كريستال بالاس", "بالاس"]),
        ("c palace", &["كريستال بالاس", "بالاس"]),
        ("everton", &["ايفرتون"]),
        ("fulham", &["فولهام"]),
        ("ipswich", &["ابسويتش", "ايبسويتش"]),
        ("leeds", &["ليدز"]),
        ("leicester", &["ليستر"]),
        ("liverpool", &["ليفربول"]),
        ("manchester city", &["مانشستر سيتي", "السيتي"]),
        ("man city", &["مانشستر سيتي", "السيتي"]),
        ("manchester united", &["مانشستر يونايتد", "اليونايتد"]),
        ("man utd", &["مانشستر يونايتد", "اليونايتد"]),
        ("newcastle", &["نيوكاسل"]),
        ("nottingham", &["نوتينغهام", "نوتنجهام", "فورست"]),
        ("southampton", &["ساوثهامبتون"]),
        ("sunderland", &["سندرلاند"]),
        ("tottenham", &["توتنهام"]),
        ("west ham", &["وست هام"]),
        ("wolverhampton", &["وولفرهامبتون", "ولفرهامبتون"]),
        ("wolves", &["وولفرهامبتون", "ولفرهامبتون"]),
        ("coventry", &["كوفنتري"]),
        ("real madrid", &["ريال مدريد"]),
        ("barcelona", &["برشلونه", "برشلونة"]),
        ("atletico", &["اتلتيكو", "اتليتيكو"]),
        ("sevilla", &["اشبيليه", "اشبيلية"]),
        ("valencia", &["فالنسيا"]),
        ("villarreal", &["فياريال"]),
        ("betis", &["بيتيس"]),
        ("sociedad", &["سوسيداد"]),
        ("bilbao", &["بيلباو", "بلباو", "اتلتيك"]),
        ("girona", &["جيرونا"]),
        ("celta", &["سيلتا"]),
        ("getafe", &["خيتافي"]),
        ("osasuna", &["اوساسونا"]),
        ("mallorca", &["مايوركا"]),
        ("espanyol", &["اسبانيول"]),
        ("paris", &["باريس"]),
        ("psg", &["باريس سان جيرمان", "باريس"]),
        ("marseille", &["مارسيليا", "مرسيليا"]),
        ("lyon", &["ليون"]),
        ("monaco", &["موناكو"]),
        ("lille", &["ليل"]),
        ("nice", &["نيس"]),
        ("lens", &["لانس", "لينس"]),
        ("rennes", &["رين"]),
        ("strasbourg", &["ستراسبورغ", "ستراسبورج"]),
        ("nantes", &["نانت"]),
        ("toulouse", &["تولوز"]),
        ("brest", &["بريست"]),
        ("bayern", &["بايرن"]),
        ("dortmund", &["دورتموند"]),
        ("leverkusen", &["ليفركوزن"]),
        ("leipzig", &["لايبزيغ", "لايبزيج"]),
        ("stuttgart", &["شتوتغارت", "شتوتجارت"]),
        ("frankfurt", &["فرانكفورت"]),
        ("wolfsburg", &["فولفسبورغ", "فولفسبورج"]),
        ("freiburg", &["فرايبورغ", "فرايبورج"]),
        ("juventus", &["يوفنتوس"]),
        ("inter", &["انتر"]),
        ("milan", &["ميلان"]),
        ("napoli", &["نابولي"]),
        ("roma", &["روما"]),
        ("lazio", &["لاتسيو"]),
        ("atalanta", &["اتالانتا"]),
        ("fiorentina", &["فيورنتينا"]),
        ("bologna", &["بولونيا"]),
        ("torino", &["تورينو"]),
        ("udinese", &["اودينيزي"]),
        ("como", &["كومو"]),
        ("benfica", &["بنفيكا"]),
        ("porto", &["بورتو"]),
        ("sporting", &["سبورتينغ", "سبورتنج"]),
        ("ajax", &["اياكس"]),
        ("psv", &["ايندهوفن"]),
        ("feyenoord", &["فينورد"]),
        ("galatasaray", &["غلطة سراي", "غلطه سراي", "جالطة سراي"]),
        ("fenerbahce", &["فنربخشة", "فنربخشه"]),
        ("besiktas", &["بشكتاش"]),
        ("celtic", &["سيلتيك"]),
        ("rangers", &["رينجرز"]),
        ("wydad", &["الوداد", "وداد"]),
        ("raja", &["الرجاء", "رجاء"]),
        ("berkane", &["بركان", "نهضه بركان"]),
        ("far rabat", &["الجيش الملكي"]),
        ("ahly", &["الاهلي", "اهلي"]),
        ("zamalek", &["الزمالك", "زمالك"]),
        ("pyramids", &["بيراميدز"]),
        ("esperance", &["الترجي", "ترجي"]),
        ("hilal", &["الهلال", "هلال"]),
        ("nassr", &["النصر", "نصر"]),
        ("ittihad", &["الاتحاد", "اتحاد"]),
        ("shabab", &["الشباب", "شباب"]),
        ("sadd", &["السد", "سد"]),
        ("duhail", &["الدحيل", "دحيل"]),
        ("ain", &["العين"]),
        ("morocco", &["المغرب"]),
        ("egypt", &["مصر"]),
        ("algeria", &["الجزائر"]),
        ("tunisia", &["تونس"]),
        ("saudi", &["السعوديه", "السعودية"]),
        ("france", &["فرنسا"]),
        ("spain", &["اسبانيا"]),
        ("england", &["انجلترا"]),
        ("germany", &["المانيا"]),
        ("italy", &["ايطاليا"]),
        ("portugal", &["البرتغال"]),
        ("brazil", &["البرازيل"]),
        ("argentina", &["الارجنتين"]),
        ("netherlands", &["هولندا"]),
        ("belgium", &["بلجيكا"]),
        ("croatia", &["كرواتيا"]),
    ];
    for (k, vals) in table {
        if n.contains(k) {
            for v in *vals {
                out.push(norm_arabic_and_latin(v));
            }
        }
    }
    out
}

fn extract_m3u8_from_embed_html(html: &str) -> Vec<String> {
    let mut found: Vec<String> = Vec::new();
    let unescaped = html.replace("\\/", "/").replace("&amp;", "&");
    // Scan for direct http(s)://...m3u8... URLs
    let bytes = unescaped.as_bytes();
    let mut i = 0;
    while i + 8 < bytes.len() {
        if unescaped[i..].starts_with("https://") || unescaped[i..].starts_with("http://") {
            let start = i;
            let mut end = i;
            while end < bytes.len() {
                let c = bytes[end];
                if matches!(c, b'"' | b'\'' | b'<' | b'>' | b' ' | b'\n' | b'\r' | b'\t' | b'`' | b')' | b']' | b'}' | b'\\') {
                    break;
                }
                end += 1;
            }
            let cand = &unescaped[start..end];
            if cand.contains(".m3u8") && !cand.contains("poster") && cand.len() >= 18 && cand.len() < 700 {
                if !found.iter().any(|u| u == cand) {
                    found.push(cand.to_string());
                }
            }
            i = end;
        } else {
            i += 1;
        }
    }
    // Also scan for base64 atob("...") encoded m3u8 URLs
    let mut pos = 0;
    while let Some(idx) = unescaped[pos..].find("atob(") {
        let after = pos + idx + 5;
        if let Some(q_start) = unescaped[after..].find(|c| c == '"' || c == '\'') {
            let quote_char = unescaped[after..].as_bytes()[q_start] as char;
            let b64_start = after + q_start + 1;
            if let Some(q_end) = unescaped[b64_start..].find(quote_char) {
                let b64 = &unescaped[b64_start..b64_start + q_end];
                if b64.len() >= 20 && b64.len() <= 900 {
                    if let Ok(decoded_bytes) = base64::engine::general_purpose::STANDARD.decode(b64) {
                        if let Ok(decoded) = String::from_utf8(decoded_bytes) {
                            let clean = decoded.trim();
                            if (clean.starts_with("https://") || clean.starts_with("http://"))
                                && clean.contains(".m3u8")
                                && !found.iter().any(|u| u == clean)
                            {
                                found.push(clean.to_string());
                            }
                        }
                    }
                }
                pos = b64_start + q_end + 1;
                continue;
            }
        }
        pos = after;
    }
    found
}

fn extract_iframe_srcs_from_html(html: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let lower = html.to_ascii_lowercase();
    let mut pos = 0;
    while let Some(idx) = lower[pos..].find("<iframe") {
        let tag_start = pos + idx;
        let Some(tag_end_rel) = lower[tag_start..].find('>') else { break };
        let tag = &html[tag_start..tag_start + tag_end_rel + 1];
        let tag_low = &lower[tag_start..tag_start + tag_end_rel + 1];
        if let Some(src_idx) = tag_low.find("src=") {
            let rest = &tag[src_idx + 4..].trim_start();
            let (val, _) = if rest.starts_with('"') || rest.starts_with('\'') {
                let q = rest.as_bytes()[0] as char;
                if let Some(end_q) = rest[1..].find(q) {
                    (&rest[1..1 + end_q], end_q)
                } else {
                    ("", 0)
                }
            } else {
                let end_sp = rest.find(|c: char| c.is_whitespace() || c == '>').unwrap_or(rest.len());
                (&rest[..end_sp], end_sp)
            };
            let clean = val.trim().replace("&amp;", "&");
            if (clean.starts_with("https://") || clean.starts_with("http://"))
                && !clean.contains("facebook.com")
                && !clean.contains("twitter.com")
                && !clean.contains("google")
                && !out.iter().any(|u| u == &clean)
            {
                out.push(clean);
            }
        }
        pos = tag_start + tag_end_rel + 1;
    }
    out
}

async fn api_koora_match_streams(Query(q): Query<MatchStreamsQuery>) -> Response {
    let home = q.home.unwrap_or_default().trim().to_string();
    let away = q.away.unwrap_or_default().trim().to_string();
    let _league = q.league.unwrap_or_default();
    if home.len() < 2 || away.len() < 2 {
        return Json(json!({ "ok": false, "servers": [] })).into_response();
    }

    let browser_ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36";
    let home_aliases = team_arabic_aliases(&home);
    let away_aliases = team_arabic_aliases(&away);

    let mut servers: Vec<Value> = Vec::new();
    let mut seen_urls = std::collections::HashSet::<String>::new();

    // Source 1: beiinmatch.com live match directory -> server 1 & server 2 -> iframe -> direct .m3u8 HLS extraction
    if let Ok(Ok(resp)) = tokio::time::timeout(
        std::time::Duration::from_secs(6),
        koora_http_client()
            .get("https://beiinmatch.com/")
            .header(reqwest::header::USER_AGENT, browser_ua)
            .header(reqwest::header::ACCEPT, "text/html,application/xhtml+xml")
            .header(reqwest::header::ACCEPT_LANGUAGE, "ar,en;q=0.9")
            .send(),
    )
    .await
    {
        if resp.status().is_success() {
            if let Ok(html) = resp.text().await {
                // Parse onclick="gTmatch(21046,'أستون_فيلا_vs_ليفربول')" or goToMatch(...)
                let mut matched_entry: Option<(String, String)> = None;
                for marker in ["gTmatch(", "goToMatch("] {
                    let mut pos = 0;
                    while let Some(idx) = html[pos..].find(marker) {
                        let start = pos + idx + marker.len();
                        let Some(close_rel) = html[start..].find(')') else { break };
                        let args = &html[start..start + close_rel];
                        pos = start + close_rel + 1;
                        let parts: Vec<&str> = args.split(',').collect();
                        if parts.len() < 2 {
                            continue;
                        }
                        let id_str = parts[0].trim().trim_matches(|c| c == '\'' || c == '"');
                        if id_str.is_empty() || !id_str.chars().all(|c| c.is_ascii_digit()) {
                            continue;
                        }
                        let slug_raw = parts
                            .last()
                            .copied()
                            .unwrap_or("")
                            .trim()
                            .trim_matches(|c| c == '\'' || c == '"');
                        let slug_norm = norm_arabic_and_latin(slug_raw);
                        let home_hit = home_aliases.iter().any(|a| a.len() >= 3 && slug_norm.contains(a.as_str()));
                        let away_hit = away_aliases.iter().any(|a| a.len() >= 3 && slug_norm.contains(a.as_str()));
                        if home_hit && away_hit {
                            matched_entry = Some((id_str.to_string(), slug_raw.to_string()));
                            break;
                        }
                    }
                    if matched_entry.is_some() {
                        break;
                    }
                }

                if let Some((match_id, slug_raw)) = matched_entry {
                    let encoded_slug: String = url::form_urlencoded::byte_serialize(slug_raw.as_bytes()).collect();
                    let page_urls = vec![
                        (1u8, format!("https://beiinmatch.com/bein/live/{}/1/{}", match_id, encoded_slug)),
                        (2u8, format!("https://beiinmatch.com/bein/live/{}/2/{}", match_id, encoded_slug)),
                    ];
                    let mut handles = Vec::new();
                    for (srv_num, page_url) in page_urls {
                        let ua_owned = browser_ua.to_string();
                        handles.push(tokio::spawn(async move {
                            let res = tokio::time::timeout(
                                std::time::Duration::from_secs(6),
                                koora_http_client()
                                    .get(&page_url)
                                    .header(reqwest::header::USER_AGENT, &ua_owned)
                                    .header(reqwest::header::REFERER, "https://beiinmatch.com/")
                                    .send(),
                            )
                            .await;
                            let Ok(Ok(r)) = res else { return (srv_num, Vec::new(), Vec::new()) };
                            if !r.status().is_success() {
                                return (srv_num, Vec::new(), Vec::new());
                            }
                            let Ok(body) = r.text().await else { return (srv_num, Vec::new(), Vec::new()) };
                            let iframes = extract_iframe_srcs_from_html(&body);
                            let mut hls_urls: Vec<(String, String)> = Vec::new();
                            for iframe_url in &iframes {
                                let iframe_origin = reqwest::Url::parse(iframe_url)
                                    .ok()
                                    .map(|u| format!("{}://{}/", u.scheme(), u.host_str().unwrap_or("")))
                                    .unwrap_or_else(|| "https://beiinmatch.com/".to_string());
                                if let Ok(Ok(ir)) = tokio::time::timeout(
                                    std::time::Duration::from_secs(5),
                                    koora_http_client()
                                        .get(iframe_url)
                                        .header(reqwest::header::USER_AGENT, &ua_owned)
                                        .header(reqwest::header::REFERER, "https://beiinmatch.com/")
                                        .send(),
                                )
                                .await
                                {
                                    if ir.status().is_success() {
                                        if let Ok(ibody) = ir.text().await {
                                            for m3u8 in extract_m3u8_from_embed_html(&ibody) {
                                                hls_urls.push((m3u8, iframe_origin.clone()));
                                            }
                                        }
                                    }
                                }
                            }
                            (srv_num, hls_urls, iframes)
                        }));
                    }

                    for h in handles {
                        let Ok((srv_num, hls_urls, iframes)) = h.await else { continue };
                        for (m3u8, ref_origin) in hls_urls {
                            let enc_ua: String = url::form_urlencoded::byte_serialize(browser_ua.as_bytes()).collect();
                            let enc_ref: String = url::form_urlencoded::byte_serialize(ref_origin.as_bytes()).collect();
                            let piped = format!("{}|User-Agent={}&Referer={}", m3u8, enc_ua, enc_ref);
                            if seen_urls.insert(m3u8.clone()) {
                                servers.push(json!({
                                    "id": format!("bm-hls-{}-{}", srv_num, servers.len() + 1),
                                    "label": if srv_num == 2 { "BeinMatch HD" } else { "BeinMatch Live" },
                                    "url": piped,
                                    "kind": "hls",
                                    "sourceSiteLabel": "beiinmatch.com",
                                    "languageCode": "AR"
                                }));
                            }
                        }
                        if servers.is_empty() {
                            for iframe_url in iframes {
                                if seen_urls.insert(iframe_url.clone()) {
                                    servers.push(json!({
                                        "id": format!("bm-if-{}-{}", srv_num, servers.len() + 1),
                                        "label": if srv_num == 2 { "BeinMatch HD" } else { "BeinMatch Live" },
                                        "url": iframe_url,
                                        "kind": "iframe",
                                        "sourceSiteLabel": "beiinmatch.com",
                                        "languageCode": "AR"
                                    }));
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    Json(json!({
        "ok": !servers.is_empty(),
        "servers": servers
    }))
    .into_response()
}

    let app = Router::new()
        .route("/api/host/info", get(api_host_info))
        .route("/api/window/mirror-frame", post(api_window_mirror_frame))
        .route("/api/window/prompt", post(api_window_prompt))
        .route("/api/window/island", post(api_window_island))
        .route("/api/window/prefs", post(api_window_prefs))
        .route("/api/window/:action", post(api_window_action))
        .route("/api/mirror/frame", post(api_mirror_push_frame))
        .route("/api/mirror/stream", get(api_mirror_mjpeg_stream))
        .route("/api/clipboard/write", post(api_clipboard_write))
        .route(
            "/api/files/save-download",
            post(api_files_save_download)
                .layer(axum::extract::DefaultBodyLimit::max(32 * 1024 * 1024)),
        )
        .route("/api/handoff/open", post(api_handoff_open))
        .route("/api/keyboard/event", post(api_keyboard_event))
        .route("/api/keyboard/poll", get(api_keyboard_poll))
        .route("/api/audio/relay/start", post(api_audio_relay_start))
        .route("/api/audio/relay/stop", post(api_audio_relay_stop))
        .route("/api/audio-bridge/qr", get(api_audio_bridge_qr))
        .route("/api/audio-bridge/token/regenerate", post(api_audio_bridge_regenerate_token))
        .route("/api/audio-bridge/devices", get(api_audio_bridge_devices))
        .route("/api/audio-bridge/start", post(api_audio_bridge_start))
        .route("/api/audio-bridge/stop", post(api_audio_bridge_stop))
        .route("/api/audio-bridge/device", post(api_audio_bridge_set_device))
        .route("/api/audio-bridge/channels", post(api_audio_bridge_set_channels))
        .route("/api/audio-bridge/buffer", post(api_audio_bridge_set_buffer))
        .route("/api/audio-bridge/volume", post(api_audio_bridge_set_volume))
        .route("/api/audio-bridge/muted", post(api_audio_bridge_set_muted))
        .route("/api/audio-bridge/stats", get(api_audio_bridge_stats))
        .route("/api/bluetooth/state", get(api_bluetooth_state))
        .route("/api/bluetooth/set", post(api_bluetooth_set))
        .route("/api/unlock/status", get(api_unlock_status))
        .route("/api/unlock/setup-helper", post(api_unlock_setup_helper))
        .route(
            "/api/unlock/password",
            post(api_unlock_save_password).delete(api_unlock_clear_password),
        )
        .route("/api/unlock/trigger", post(api_unlock_trigger))
        .route("/api/network/scan", get(api_network_scan))
        .route("/api/network/device/control", post(api_network_device_control))
        .route("/api/network/restore-all", post(api_network_restore_all))
        .route("/api/network/install-engine", post(api_network_install_engine))
        .route("/api/network/engine-status", get(api_network_engine_status))
        .route("/api/system/metrics", get(api_system_metrics))
        .route("/api/device/telemetry", get(api_device_telemetry))
        .route("/api/device/control", post(api_device_control))
        .route("/api/boost/scan", get(api_boost_scan))
        .route("/api/boost/clean", post(api_boost_clean))
        .route("/api/system/startup", get(api_system_startup_get).post(api_system_startup_set))
        .route("/api/network/speedtest/download", get(api_network_speedtest_download))
        .route("/api/network/speedtest/upload", post(api_network_speedtest_upload))
        .route("/api/rooms", post(api_create_room))
        .route("/api/rooms/:room_id/verify", get(api_verify_room))
        .route("/api/rooms/:room_id/peer-offline", post(api_peer_offline))
        .route("/api/rooms/verify-pin", post(api_verify_pin))
        .route("/api/rooms/join-code", post(api_join_code))
        .route("/api/releases/info", get(api_releases_info))
        .route("/api/updates/check", get(api_updates_check))
        .route("/api/updates/install", post(api_updates_install))
        .route("/api/updates/status", get(api_updates_status))
        .route("/api/app/uninstall", post(api_app_uninstall))
        .route("/ws", get(ws_upgrade_handler))
        .fallback(static_embed_handler)
        .layer(cors);

    #[derive(Deserialize)]
    struct OpenVlcPayload {
        url: String,
        #[serde(default)]
        preferred: Option<String>,
        #[serde(default)]
        title: Option<String>,
        #[serde(default)]
        ua: Option<String>,
        #[serde(default)]
        referer: Option<String>,
    }

    async fn api_koora_native_players() -> Response {
        let players = crate::stream_engine::detect_native_players();
        Json(json!({
            "ok": true,
            "engine": "rust-core",
            "players": players,
        }))
        .into_response()
    }

    async fn api_koora_open_vlc(Json(payload): Json<OpenVlcPayload>) -> Response {
        let Some(validated) = validate_public_stream_url(payload.url.trim()).await else {
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({ "ok": false, "error": "Invalid or blocked stream URL" })),
            )
                .into_response();
        };
        let headers = crate::stream_engine::StreamHeaders {
            user_agent: payload.ua,
            referer: payload.referer,
            cookie: None,
        };
        let res = crate::stream_engine::launch_external_player(
            validated.as_str(),
            payload.preferred.as_deref(),
            payload.title.as_deref(),
            &headers,
            crate::stream_engine::StreamProfile::LiveSportsLowLatency,
        );
        match res {
            Ok(engine) => Json(json!({ "ok": true, "launched": engine })).into_response(),
            Err(err) => (
                StatusCode::NOT_FOUND,
                Json(json!({ "ok": false, "error": err })),
            )
                .into_response(),
        }
    }

    const MAX_MEDIA_UPLOAD_BYTES: u64 = 5 * 1024 * 1024 * 1024;
    const MEDIA_TTL_MS: u64 = 24 * 60 * 60 * 1000;

    #[derive(Clone)]
    struct StoredMediaEntry {
        path: PathBuf,
        name: String,
        mime: String,
        room_id: String,
        created_at: u64,
    }

    static MEDIA_FILES: std::sync::OnceLock<RwLock<HashMap<String, StoredMediaEntry>>> =
        std::sync::OnceLock::new();

    fn media_store() -> &'static RwLock<HashMap<String, StoredMediaEntry>> {
        MEDIA_FILES.get_or_init(|| RwLock::new(HashMap::new()))
    }

    fn media_base_dir() -> PathBuf {
        std::env::temp_dir().join("ad-rusty-media")
    }

    fn is_strict_media_id(id: &str) -> bool {
        (16..=40).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_hexdigit())
    }

    fn sanitize_media_filename(raw: &str) -> String {
        let base = raw
            .rsplit(['/', '\\'])
            .next()
            .unwrap_or("file")
            .chars()
            .map(|c| {
                if c.is_control()
                    || matches!(c, '\r' | '\n' | '"' | '\\' | '/' | ':' | '*' | '?' | '<' | '>' | '|')
                {
                    '_'
                } else {
                    c
                }
            })
            .collect::<String>();
        let trimmed = base.trim();
        let fallback = if trimmed.is_empty() { "file" } else { trimmed };
        fallback.chars().take(180).collect()
    }

    fn normalize_server_mime(raw: &str) -> String {
        let clean = raw
            .split(';')
            .next()
            .unwrap_or("")
            .trim()
            .to_ascii_lowercase();
        if clean.is_empty() {
            return "application/octet-stream".to_string();
        }
        let mut parts = clean.split('/');
        let (Some(major), Some(minor), None) = (parts.next(), parts.next(), parts.next()) else {
            return "application/octet-stream".to_string();
        };
        let valid_part = |p: &str| {
            !p.is_empty()
                && p.bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || matches!(b, b'.' | b'+' | b'-'))
        };
        if valid_part(major) && valid_part(minor) {
            clean.chars().take(120).collect()
        } else {
            "application/octet-stream".to_string()
        }
    }

    fn must_force_attachment(mime: &str, name: &str) -> bool {
        let lower = name.to_ascii_lowercase();
        const BLOCKED_EXTS: &[&str] = &[
            ".html", ".htm", ".xhtml", ".svg", ".xml", ".mht", ".js", ".mjs", ".cjs", ".exe",
            ".bat", ".cmd", ".ps1", ".sh", ".apk", ".msi", ".scr", ".vbs",
        ];
        if BLOCKED_EXTS.iter().any(|ext| lower.ends_with(ext)) {
            return true;
        }
        matches!(
            mime,
            "text/html"
                | "application/xhtml+xml"
                | "image/svg+xml"
                | "text/javascript"
                | "application/javascript"
                | "application/xml"
                | "text/xml"
                | "application/x-msdownload"
                | "application/vnd.android.package-archive"
        )
    }

    fn pct_encode_rfc5987(input: &str) -> String {
        let mut out = String::with_capacity(input.len());
        for b in input.bytes() {
            if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'.' | b'_' | b'~') {
                out.push(b as char);
            } else {
                out.push('%');
                const HEX: &[u8; 16] = b"0123456789ABCDEF";
                out.push(HEX[(b >> 4) as usize] as char);
                out.push(HEX[(b & 0x0F) as usize] as char);
            }
        }
        out
    }

    fn header_str(headers: &axum::http::HeaderMap, name: &str) -> Option<String> {
        headers
            .get(name)
            .and_then(|v| v.to_str().ok())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
    }

    #[derive(Deserialize)]
    struct MediaUploadQuery {
        room: Option<String>,
        token: Option<String>,
        name: Option<String>,
        mime: Option<String>,
    }

    fn media_meta_path(file_id: &str) -> PathBuf {
        media_base_dir().join(format!("{}.meta.json", file_id))
    }

    fn load_media_entry_from_disk(file_id: &str) -> Option<StoredMediaEntry> {
        if !is_strict_media_id(file_id) {
            return None;
        }
        let meta_path = media_meta_path(file_id);
        let raw = std::fs::read_to_string(&meta_path).ok()?;
        let val: Value = serde_json::from_str(&raw).ok()?;
        let bin_path = media_base_dir().join(format!("{}.bin", file_id));
        if !bin_path.exists() {
            return None;
        }
        let room_id = val.get("roomId")?.as_str()?.to_ascii_uppercase();
        let name = sanitize_media_filename(val.get("name")?.as_str()?);
        let mime = normalize_server_mime(
            val.get("mime")
                .and_then(|v| v.as_str())
                .unwrap_or("application/octet-stream"),
        );
        let created_at = val
            .get("createdAt")
            .and_then(|v| v.as_u64())
            .unwrap_or_else(now_ms);
        let entry = StoredMediaEntry {
            path: bin_path,
            name,
            mime,
            room_id,
            created_at,
        };
        if let Ok(mut store) = media_store().write() {
            store.insert(file_id.to_string(), entry.clone());
        }
        Some(entry)
    }

    #[derive(Deserialize)]
    struct MediaAuthQuery {
        room: Option<String>,
        token: Option<String>,
        download: Option<String>,
    }

    async fn api_media_upload(
        State(state): State<Arc<AppState>>,
        Query(q): Query<MediaUploadQuery>,
        headers: axum::http::HeaderMap,
        body: axum::body::Body,
    ) -> Response {
        use std::io::Write;

        let room_id = q
            .room
            .or_else(|| header_str(&headers, "x-room-id"))
            .unwrap_or_default()
            .trim()
            .to_ascii_uppercase();
        let token_val = q
            .token
            .or_else(|| header_str(&headers, "x-room-token"))
            .unwrap_or_default()
            .trim()
            .to_string();

        let authorized_room_id = {
            let guard = match state.rooms.read() {
                Ok(g) => g,
                Err(_) => {
                    return (
                        StatusCode::INTERNAL_SERVER_ERROR,
                        Json(json!({ "ok": false, "error": "Room lock error" })),
                    )
                        .into_response();
                }
            };
            match guard.get(&room_id) {
                Some(room) if !token_val.is_empty() && safe_eq(&room.token, &token_val) => {
                    room.room_id.clone()
                }
                _ => {
                    return (
                        StatusCode::UNAUTHORIZED,
                        Json(json!({ "ok": false, "error": "Unauthorized room credentials" })),
                    )
                        .into_response();
                }
            }
        };

        if let Some(len_str) = header_str(&headers, "content-length") {
            if let Ok(len) = len_str.parse::<u64>() {
                if len > MAX_MEDIA_UPLOAD_BYTES {
                    return (
                        StatusCode::PAYLOAD_TOO_LARGE,
                        Json(json!({ "ok": false, "error": "File exceeds 5 GB limit" })),
                    )
                        .into_response();
                }
            }
        }

        let safe_name = sanitize_media_filename(
            q.name
                .or_else(|| header_str(&headers, "x-file-name"))
                .as_deref()
                .unwrap_or("file"),
        );
        let mime_type = normalize_server_mime(
            q.mime
                .or_else(|| header_str(&headers, "x-file-mime"))
                .as_deref()
                .unwrap_or("application/octet-stream"),
        );

        let mut id_bytes = [0u8; 12];
        OsRng.fill_bytes(&mut id_bytes);
        let file_id = hex::encode(id_bytes);
        let base_dir = media_base_dir();
        let target_path = base_dir.join(format!("{}.bin", file_id));

        let create_path = target_path.clone();
        let mut file_opt = match tokio::task::spawn_blocking(move || {
            let _ = std::fs::create_dir_all(&base_dir);
            std::fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&create_path)
        })
        .await
        {
            Ok(Ok(f)) => Some(f),
            _ => {
                return (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    Json(json!({ "ok": false, "error": "Failed to create upload file" })),
                )
                    .into_response();
            }
        };

        let mut stream = body.into_data_stream();
        let mut bytes_written: u64 = 0;

        while let Some(chunk_res) = stream.next().await {
            let chunk = match chunk_res {
                Ok(c) => c,
                Err(_) => {
                    drop(file_opt.take());
                    let _ = std::fs::remove_file(&target_path);
                    return (
                        StatusCode::BAD_REQUEST,
                        Json(json!({ "ok": false, "error": "Upload stream interrupted" })),
                    )
                        .into_response();
                }
            };
            let chunk_len = chunk.len() as u64;
            if bytes_written.saturating_add(chunk_len) > MAX_MEDIA_UPLOAD_BYTES {
                drop(file_opt.take());
                let _ = std::fs::remove_file(&target_path);
                return (
                    StatusCode::PAYLOAD_TOO_LARGE,
                    Json(json!({ "ok": false, "error": "File exceeds 5 GB limit" })),
                )
                    .into_response();
            }
            let Some(mut f) = file_opt.take() else {
                let _ = std::fs::remove_file(&target_path);
                return (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    Json(json!({ "ok": false, "error": "Upload writer closed" })),
                )
                    .into_response();
            };
            let write_outcome = tokio::task::spawn_blocking(move || {
                let res = f.write_all(&chunk);
                (f, res)
            })
            .await;
            match write_outcome {
                Ok((returned_f, Ok(()))) => {
                    file_opt = Some(returned_f);
                    bytes_written = bytes_written.saturating_add(chunk_len);
                }
                _ => {
                    let _ = std::fs::remove_file(&target_path);
                    return (
                        StatusCode::INTERNAL_SERVER_ERROR,
                        Json(json!({ "ok": false, "error": "Disk write error" })),
                    )
                        .into_response();
                }
            }
        }

        if let Some(mut f) = file_opt.take() {
            let _ = tokio::task::spawn_blocking(move || {
                let _ = f.flush();
            })
            .await;
        }

        let now = now_ms();
        if let Ok(mut guard) = state.rooms.write() {
            if let Some(room) = guard.get_mut(&authorized_room_id) {
                room.last_activity_at = now;
            }
        }
        if let Ok(mut store) = media_store().write() {
            let cutoff = now.saturating_sub(MEDIA_TTL_MS);
            let expired: Vec<(String, PathBuf)> = store
                .iter()
                .filter(|(_, e)| e.created_at < cutoff)
                .map(|(k, e)| (k.clone(), e.path.clone()))
                .collect();
            for (k, p) in expired {
                store.remove(&k);
                let _ = std::fs::remove_file(p);
                let _ = std::fs::remove_file(media_meta_path(&k));
            }
            let sidecar_json = json!({
                "name": safe_name,
                "mime": mime_type,
                "size": bytes_written,
                "roomId": authorized_room_id,
                "createdAt": now,
            })
            .to_string();
            let _ = std::fs::write(media_meta_path(&file_id), sidecar_json);
            store.insert(
                file_id.clone(),
                StoredMediaEntry {
                    path: target_path,
                    name: safe_name.clone(),
                    mime: mime_type.clone(),
                    room_id: authorized_room_id.clone(),
                    created_at: now,
                },
            );
        }

        let url = format!(
            "/api/media/{}?room={}&token={}",
            file_id,
            pct_encode_rfc5987(&authorized_room_id),
            pct_encode_rfc5987(&token_val)
        );
        Json(json!({
            "ok": true,
            "fileId": file_id,
            "fileName": safe_name,
            "mimeType": mime_type,
            "sizeBytes": bytes_written,
            "url": url,
        }))
        .into_response()
    }

    async fn api_media_download(
        State(state): State<Arc<AppState>>,
        Path(file_id): Path<String>,
        Query(q): Query<MediaAuthQuery>,
        method: Method,
        headers: axum::http::HeaderMap,
    ) -> Response {
        use std::io::{Read, Seek, SeekFrom};

        if !is_strict_media_id(&file_id) {
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({ "ok": false, "error": "Invalid media ID" })),
            )
                .into_response();
        }

        let entry = match media_store().read() {
            Ok(store) => store.get(&file_id).cloned(),
            Err(_) => {
                return (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    Json(json!({ "ok": false, "error": "Media store error" })),
                )
                    .into_response();
            }
        }
        .or_else(|| load_media_entry_from_disk(&file_id));
        let Some(entry) = entry else {
            return (
                StatusCode::NOT_FOUND,
                Json(json!({ "ok": false, "error": "Media not found" })),
            )
                .into_response();
        };

        let room_id = q
            .room
            .or_else(|| header_str(&headers, "x-room-id"))
            .unwrap_or_default()
            .trim()
            .to_ascii_uppercase();
        let token_val = q
            .token
            .or_else(|| header_str(&headers, "x-room-token"))
            .unwrap_or_default()
            .trim()
            .to_string();

        let authorized = state
            .rooms
            .read()
            .ok()
            .and_then(|g| {
                let room = g.get(&room_id)?;
                Some(
                    room.room_id == entry.room_id
                        && !token_val.is_empty()
                        && safe_eq(&room.token, &token_val),
                )
            })
            .unwrap_or(false);
        if !authorized {
            return (
                StatusCode::UNAUTHORIZED,
                Json(json!({ "ok": false, "error": "Unauthorized" })),
            )
                .into_response();
        }

        let (Ok(base_canon), Ok(target_canon)) =
            (media_base_dir().canonicalize(), entry.path.canonicalize())
        else {
            return (
                StatusCode::NOT_FOUND,
                Json(json!({ "ok": false, "error": "Media file missing" })),
            )
                .into_response();
        };
        if !target_canon.starts_with(&base_canon) {
            return (
                StatusCode::FORBIDDEN,
                Json(json!({ "ok": false, "error": "Forbidden" })),
            )
                .into_response();
        }

        let Ok(meta) = std::fs::metadata(&target_canon) else {
            return (
                StatusCode::NOT_FOUND,
                Json(json!({ "ok": false, "error": "Media file missing" })),
            )
                .into_response();
        };
        let total_size = meta.len();

        let explicit_download = q.download.as_deref() == Some("1");
        let must_attach = must_force_attachment(&entry.mime, &entry.name);
        let force_download = explicit_download || must_attach;
        let content_type = if must_attach {
            "application/octet-stream"
        } else {
            entry.mime.as_str()
        };
        let ascii_name: String = entry
            .name
            .chars()
            .map(|c| {
                if c.is_ascii() && !c.is_control() && c != '"' && c != '\\' {
                    c
                } else {
                    '_'
                }
            })
            .collect();
        let disposition = format!(
            "{}; filename=\"{}\"; filename*=UTF-8''{}",
            if force_download { "attachment" } else { "inline" },
            ascii_name,
            pct_encode_rfc5987(&entry.name)
        );

        let range_parsed: Option<(u64, u64)> = if let Some(range_raw) = header_str(&headers, "range")
        {
            if total_size == 0 {
                return Response::builder()
                    .status(StatusCode::RANGE_NOT_SATISFIABLE)
                    .header(header::CONTENT_RANGE, "bytes */0")
                    .body(axum::body::Body::empty())
                    .unwrap_or_else(|_| StatusCode::RANGE_NOT_SATISFIABLE.into_response());
            }
            let spec = range_raw
                .strip_prefix("bytes=")
                .or_else(|| range_raw.strip_prefix("BYTES="))
                .map(|s| s.trim());
            let Some(spec) = spec else {
                return Response::builder()
                    .status(StatusCode::RANGE_NOT_SATISFIABLE)
                    .header(header::CONTENT_RANGE, format!("bytes */{}", total_size))
                    .body(axum::body::Body::empty())
                    .unwrap_or_else(|_| StatusCode::RANGE_NOT_SATISFIABLE.into_response());
            };
            let mut parts = spec.split('-');
            let (Some(start_s), Some(end_s), None) = (parts.next(), parts.next(), parts.next())
            else {
                return Response::builder()
                    .status(StatusCode::RANGE_NOT_SATISFIABLE)
                    .header(header::CONTENT_RANGE, format!("bytes */{}", total_size))
                    .body(axum::body::Body::empty())
                    .unwrap_or_else(|_| StatusCode::RANGE_NOT_SATISFIABLE.into_response());
            };
            let range_res = if start_s.is_empty() && !end_s.is_empty() {
                match end_s.parse::<u64>() {
                    Ok(suffix) if suffix > 0 => {
                        Some((total_size.saturating_sub(suffix), total_size - 1))
                    }
                    _ => None,
                }
            } else {
                let start = if start_s.is_empty() {
                    Ok(0u64)
                } else {
                    start_s.parse::<u64>()
                };
                let end = if end_s.is_empty() {
                    Ok(total_size - 1)
                } else {
                    end_s.parse::<u64>()
                };
                match (start, end) {
                    (Ok(s), Ok(e)) if s < total_size && e >= s => Some((s, e.min(total_size - 1))),
                    _ => None,
                }
            };
            let Some(pair) = range_res else {
                return Response::builder()
                    .status(StatusCode::RANGE_NOT_SATISFIABLE)
                    .header(header::CONTENT_RANGE, format!("bytes */{}", total_size))
                    .body(axum::body::Body::empty())
                    .unwrap_or_else(|_| StatusCode::RANGE_NOT_SATISFIABLE.into_response());
            };
            Some(pair)
        } else {
            None
        };

        let (status, start, end, content_length) = match range_parsed {
            Some((s, e)) => (StatusCode::PARTIAL_CONTENT, s, e, e - s + 1),
            None => (
                StatusCode::OK,
                0,
                total_size.saturating_sub(1),
                total_size,
            ),
        };

        let mut builder = Response::builder()
            .status(status)
            .header("X-Content-Type-Options", "nosniff")
            .header(header::ACCEPT_RANGES, "bytes")
            .header(header::CONTENT_TYPE, content_type)
            .header(header::CACHE_CONTROL, "private, max-age=3600")
            .header(header::CONTENT_DISPOSITION, disposition)
            .header(header::CONTENT_LENGTH, content_length.to_string());

        if let Some((s, e)) = range_parsed {
            builder = builder.header(
                header::CONTENT_RANGE,
                format!("bytes {}-{}/{}", s, e, total_size),
            );
        }

        if method == Method::HEAD || content_length == 0 {
            return builder
                .body(axum::body::Body::empty())
                .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response());
        }

        let open_res = std::fs::File::open(&target_canon).and_then(|mut f| {
            f.seek(SeekFrom::Start(start))?;
            Ok(f)
        });
        let Ok(file) = open_res else {
            return (
                StatusCode::NOT_FOUND,
                Json(json!({ "ok": false, "error": "Media file missing" })),
            )
                .into_response();
        };

        let remaining = end - start + 1;
        let byte_stream = futures_util::stream::unfold(
            (Some(file), remaining),
            |(f_opt, rem)| async move {
                if rem == 0 {
                    return None;
                }
                let mut f = f_opt?;
                let to_read = rem.min(128 * 1024) as usize;
                let res = tokio::task::spawn_blocking(move || {
                    let mut buf = vec![0u8; to_read];
                    match f.read(&mut buf) {
                        Ok(0) => (f, Ok(Vec::new())),
                        Ok(n) => {
                            buf.truncate(n);
                            (f, Ok(buf))
                        }
                        Err(e) => (f, Err(e)),
                    }
                })
                .await;
                match res {
                    Ok((f, Ok(data))) if !data.is_empty() => {
                        let read_len = data.len() as u64;
                        let next_rem = rem.saturating_sub(read_len);
                        Some((
                            Ok::<axum::body::Bytes, std::io::Error>(axum::body::Bytes::from(data)),
                            (Some(f), next_rem),
                        ))
                    }
                    Ok((_, Ok(_))) => None,
                    Ok((_, Err(e))) => Some((Err(e), (None, 0))),
                    Err(_) => Some((
                        Err(std::io::Error::new(
                            std::io::ErrorKind::Other,
                            "read task failed",
                        )),
                        (None, 0),
                    )),
                }
            },
        );

        builder
            .body(axum::body::Body::from_stream(byte_stream))
            .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
    }

    let media_cors = CorsLayer::new()
        .allow_origin(AllowOrigin::predicate(|origin: &HeaderValue, _req| {
            let s = origin.to_str().unwrap_or("");
            is_allowed_local_origin(s)
        }))
        .allow_methods([Method::GET, Method::POST, Method::HEAD, Method::OPTIONS])
        .allow_headers([
            header::CONTENT_TYPE,
            header::ACCEPT,
            header::RANGE,
            axum::http::HeaderName::from_static("x-room-id"),
            axum::http::HeaderName::from_static("x-room-token"),
            axum::http::HeaderName::from_static("x-file-name"),
            axum::http::HeaderName::from_static("x-file-mime"),
        ])
        .expose_headers([
            header::CONTENT_RANGE,
            header::ACCEPT_RANGES,
            header::CONTENT_LENGTH,
            header::CONTENT_DISPOSITION,
        ]);

    let media_routes: Router<Arc<AppState>> = Router::new()
        .route(
            "/api/media/upload",
            post(api_media_upload).layer(axum::extract::DefaultBodyLimit::disable()),
        )
        .route("/api/media/:file_id", get(api_media_download))
        .layer(media_cors);

    let koora_cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods([Method::GET, Method::POST, Method::HEAD, Method::OPTIONS])
        .allow_headers(Any)
        .expose_headers(Any);

    let koora_routes: Router<Arc<AppState>> = Router::new()
        .route("/api/koora/proxy", get(api_koora_proxy))
        .route("/api/koora/probe", get(api_koora_probe))
        .route("/api/koora/matches", get(api_koora_matches))
        .route("/api/koora/match-streams", get(api_koora_match_streams))
        .route("/api/koora/native-players", get(api_koora_native_players))
        .route("/api/koora/open-vlc", post(api_koora_open_vlc))
        .layer(koora_cors);

    let reaper_state = Arc::clone(&state);
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(std::time::Duration::from_secs(3));
        loop {
            interval.tick().await;
            let now = now_ms();
            if let Ok(mut guard) = reaper_state.rooms.write() {
                for room in guard.values_mut() {
                    let stale_ids: Vec<String> = room
                        .clients
                        .iter()
                        .filter(|(_, c)| now.saturating_sub(c.last_seen_at) > 600_000)
                        .map(|(cid, _)| cid.clone())
                        .collect();
                    if stale_ids.is_empty() {
                        continue;
                    }
                    for cid in stale_ids {
                        if let Some(old_client) = room.clients.remove(&cid) {
                            let _ = old_client.tx.send(Message::Close(Some(
                                axum::extract::ws::CloseFrame {
                                    code: 4000,
                                    reason: "Heartbeat timeout".into(),
                                },
                            )));
                        }
                    }
                    sync_room_peers(room);
                    let peers_msg = json!({
                        "type": "room:peers",
                        "peers": room.state.get("peers").cloned().unwrap_or_else(|| json!([]))
                    });
                    broadcast_room(room, &peers_msg, None);
                }
            }
        }
    });

    let app = app.merge(media_routes).merge(koora_routes).with_state(state);

    axum::serve(
        listener,
        app.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .await?;
    Ok(())
}
