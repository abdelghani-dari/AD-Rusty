#![allow(dead_code)]

//! Shared Rust multimedia control plane for AD Rusty Desktop.
//!
//! Architecture:
//! - Control plane lives in Rust (playlists, headers, failover, profiles, recovery).
//! - Media decode stays in zero-copy native engines (libVLC / libmpv / hardware VLC / MediaCodec).
//! - Never pipes decoded frames through CPU buffers or a WebView when a native surface is used.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StreamProfile {
    /// Minimal caching, fast discontinuity recovery, linear sync, no blind ring-buffer loops.
    LiveSportsLowLatency,
    /// Deeper read-ahead buffer, frame-accurate seeking, full SRT/ASS RTL subtitle support.
    VodLocalFile,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamHeaders {
    pub user_agent: Option<String>,
    pub referer: Option<String>,
    pub cookie: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamSource {
    pub id: String,
    pub label: String,
    pub url: String,
    pub backup_urls: Vec<String>,
    pub headers: StreamHeaders,
    pub profile: StreamProfile,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrackInfo {
    pub id: i32,
    pub language: Option<String>,
    pub title: String,
    pub kind: String, // "audio" | "subtitle" | "video"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaybackStats {
    pub fps: f32,
    pub dropped_frames: u64,
    pub bitrate_kbps: u32,
    pub cache_ms: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PlaybackState {
    Idle,
    Opening,
    Buffering,
    Playing,
    Paused,
    RefreshingLiveEdge,
    Error(String),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativePlayerOption {
    pub id: String,
    pub name: String,
    pub path: String,
    pub supports_gpu_surface: bool,
    pub recommended_for: String,
}

/// Abstract control contract shared across embedded libVLC, libmpv, and Android MediaCodec surfaces.
pub trait NativePlayerEngine: Send + Sync {
    fn open(&mut self, source: &StreamSource) -> Result<(), String>;
    fn play(&mut self) -> Result<(), String>;
    fn pause(&mut self) -> Result<(), String>;
    fn stop(&mut self) -> Result<(), String>;
    fn set_volume(&mut self, percent: u8) -> Result<(), String>;
    fn set_muted(&mut self, muted: bool) -> Result<(), String>;
    fn set_aspect_ratio(&mut self, ratio: &str) -> Result<(), String>;
    fn list_tracks(&self) -> Vec<TrackInfo>;
    fn select_audio_track(&mut self, track_id: i32) -> Result<(), String>;
    fn select_subtitle_track(&mut self, track_id: i32) -> Result<(), String>;
    fn stats(&self) -> PlaybackStats;
    fn state(&self) -> PlaybackState;
}

/// Exact libVLC CLI/instance flags tuned for each playback profile.
/// Uses hardware decode (D3D11VA on Windows / MediaCodec on Android) and avoids
/// stalling on malformed MPEG-TS PCR discontinuities.
pub fn build_libvlc_args(profile: StreamProfile, headers: &StreamHeaders, title: Option<&str>) -> Vec<String> {
    let mut args = vec![
        "--no-video-title-show".to_string(),
        "--no-playlist-autostart".to_string(),
        "--clock-jitter=0".to_string(),
        "--clock-synchro=0".to_string(),
    ];

    match profile {
        StreamProfile::LiveSportsLowLatency => {
            args.extend([
                "--network-caching=1200".to_string(),
                "--live-caching=1200".to_string(),
                "--drop-late-frames".to_string(),
                "--skip-frames".to_string(),
                "--avcodec-hw=any".to_string(),
                "--http-reconnect".to_string(),
                // Intentionally keep single connection steady; AD Rusty's Smart Refresh
                // handles full clean socket reopen if a 30s loop or dead stall occurs.
            ]);
        }
        StreamProfile::VodLocalFile => {
            args.extend([
                "--network-caching=3500".to_string(),
                "--file-caching=2500".to_string(),
                "--avcodec-hw=any".to_string(),
                "--sub-autodetect-file".to_string(),
                "--freetype-rel-fontsize=18".to_string(),
            ]);
        }
    }

    if let Some(ua) = headers.user_agent.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        args.push(format!("--http-user-agent={}", sanitize_cli_header(ua)));
    }
    if let Some(referer) = headers.referer.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let low = referer.to_ascii_lowercase();
        if low.starts_with("http://") || low.starts_with("https://") {
            args.push(format!("--http-referrer={}", sanitize_cli_header(referer)));
        }
    }
    if let Some(t) = title.map(str::trim).filter(|s| !s.is_empty()) {
        let clean: String = t.replace(['\r', '\n'], " ").chars().take(80).collect();
        args.push(format!("--meta-title={clean}"));
    }

    args
}

/// Equivalent libmpv option set when lower-latency frame/buffer control is desired.
pub fn build_libmpv_args(profile: StreamProfile, headers: &StreamHeaders) -> Vec<String> {
    let mut args = vec![
        "--hwdec=auto-safe".to_string(),
        "--gpu-api=d3d11".to_string(),
        "--force-window=immediate".to_string(),
    ];

    match profile {
        StreamProfile::LiveSportsLowLatency => {
            args.extend([
                "--profile=low-latency".to_string(),
                "--cache=yes".to_string(),
                "--cache-secs=4".to_string(),
                "--demuxer-readahead-secs=3".to_string(),
                "--demuxer-max-bytes=16MiB".to_string(),
                "--untimed=no".to_string(),
                "--video-sync=audio".to_string(),
            ]);
        }
        StreamProfile::VodLocalFile => {
            args.extend([
                "--cache=yes".to_string(),
                "--cache-secs=20".to_string(),
                "--demuxer-max-bytes=128MiB".to_string(),
                "--sub-auto=fuzzy".to_string(),
            ]);
        }
    }

    if let Some(ua) = headers.user_agent.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        args.push(format!("--user-agent={}", sanitize_cli_header(ua)));
    }
    if let Some(referer) = headers.referer.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let low = referer.to_ascii_lowercase();
        if low.starts_with("http://") || low.starts_with("https://") {
            args.push(format!("--referrer={}", sanitize_cli_header(referer)));
        }
    }

    args
}

fn sanitize_cli_header(raw: &str) -> String {
    raw.replace(['\r', '\n', '\0'], "")
        .trim()
        .chars()
        .take(300)
        .collect()
}

fn candidate_paths(binary_name: &str, extra_paths: &[&str]) -> Vec<PathBuf> {
    let mut list: Vec<PathBuf> = extra_paths.iter().map(PathBuf::from).collect();
    if let Ok(path_env) = std::env::var("PATH") {
        for dir in std::env::split_paths(&path_env) {
            list.push(dir.join(binary_name));
        }
    }
    list
}

pub fn find_vlc_binary() -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    let cands = candidate_paths(
        "vlc.exe",
        &[
            r"C:\Program Files\VideoLAN\VLC\vlc.exe",
            r"C:\Program Files (x86)\VideoLAN\VLC\vlc.exe",
        ],
    );
    #[cfg(not(target_os = "windows"))]
    let cands = candidate_paths(
        "vlc",
        &["/usr/bin/vlc", "/usr/local/bin/vlc", "/Applications/VLC.app/Contents/MacOS/VLC"],
    );

    cands.into_iter().find(|p| p.is_file())
}

pub fn find_mpv_binary() -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    let cands = candidate_paths(
        "mpv.exe",
        &[
            r"C:\Program Files\mpv\mpv.exe",
            r"C:\mpv\mpv.exe",
        ],
    );
    #[cfg(not(target_os = "windows"))]
    let cands = candidate_paths(
        "mpv",
        &["/usr/bin/mpv", "/usr/local/bin/mpv", "/opt/homebrew/bin/mpv"],
    );

    cands.into_iter().find(|p| p.is_file())
}

pub fn detect_native_players() -> Vec<NativePlayerOption> {
    let mut found = Vec::new();
    if let Some(vlc) = find_vlc_binary() {
        found.push(NativePlayerOption {
            id: "vlc".to_string(),
            name: "VLC Media Player".to_string(),
            path: vlc.to_string_lossy().to_string(),
            supports_gpu_surface: true,
            recommended_for: "Best IPTV & HEVC resilience".to_string(),
        });
    }
    if let Some(mpv) = find_mpv_binary() {
        found.push(NativePlayerOption {
            id: "mpv".to_string(),
            name: "mpv".to_string(),
            path: mpv.to_string_lossy().to_string(),
            supports_gpu_surface: true,
            recommended_for: "Lowest-latency sports playback".to_string(),
        });
    }
    found
}

fn spawn_detached(bin: &Path, args: &[String], url: &str) -> Result<(), String> {
    let mut cmd = Command::new(bin);
    cmd.args(args)
        .arg(url)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(target_os = "windows")]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd.spawn()
        .map(|_| ())
        .map_err(|e| format!("Failed to launch native player: {e}"))
}

/// Launches the stream in the user's installed hardware-accelerated VLC (preferred) or mpv
/// with exact Live Sports flags and custom HTTP headers (zero browser MSE limits).
pub fn launch_external_player(
    url: &str,
    preferred: Option<&str>,
    title: Option<&str>,
    headers: &StreamHeaders,
    profile: StreamProfile,
) -> Result<&'static str, String> {
    let prefer_mpv = preferred
        .map(|s| s.eq_ignore_ascii_case("mpv"))
        .unwrap_or(false);

    if prefer_mpv {
        if let Some(mpv) = find_mpv_binary() {
            let mut args = build_libmpv_args(profile, headers);
            if let Some(t) = title.map(str::trim).filter(|s| !s.is_empty()) {
                let clean: String = t.replace(['\r', '\n'], " ").chars().take(80).collect();
                args.push(format!("--force-media-title={clean}"));
            }
            spawn_detached(&mpv, &args, url)?;
            return Ok("mpv");
        }
    }

    if let Some(vlc) = find_vlc_binary() {
        let args = build_libvlc_args(profile, headers, title);
        spawn_detached(&vlc, &args, url)?;
        return Ok("vlc");
    }

    if let Some(mpv) = find_mpv_binary() {
        let args = build_libmpv_args(profile, headers);
        spawn_detached(&mpv, &args, url)?;
        return Ok("mpv");
    }

    Err("No native VLC or mpv player found on this PC".to_string())
}
