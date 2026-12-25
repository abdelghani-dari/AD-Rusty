use crate::audio::{
    list_output_devices, start_output_stream_resilient, AudioDeviceInfo,
    RING_BUFFER_CAPACITY_SAMPLES,
};
use crate::network::spawn_udp_receiver;
use crate::protocol::{QrPairingPayload, SharedBridgeState, DEFAULT_UDP_PORT, SAMPLE_RATE};
use qrcode::render::svg;
use qrcode::QrCode;
use rand::Rng;
use ringbuf::traits::Split;
use ringbuf::HeapRb;
use serde::Serialize;
use std::sync::atomic::Ordering;
use std::sync::mpsc;
use std::sync::{Arc, Mutex, OnceLock};
use std::thread::{self, JoinHandle};
use std::time::{SystemTime, UNIX_EPOCH};

const TOKEN_ALPHABET: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789abcdefghijkmnopqrstuvwxyz";

fn generate_token_12() -> String {
    let mut rng = rand::thread_rng();
    (0..12)
        .map(|_| {
            let idx = rng.gen_range(0..TOKEN_ALPHABET.len());
            TOKEN_ALPHABET[idx] as char
        })
        .collect()
}

fn resolve_lan_ip() -> String {
    local_ip_address::local_ip()
        .map(|ip| ip.to_string())
        .unwrap_or_else(|_| "127.0.0.1".to_string())
}

fn now_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QrDataResponse {
    pub running: bool,
    pub ip: String,
    pub port: u16,
    pub token: String,
    pub sr: u32,
    pub ch: u8,
    pub json: String,
    pub svg: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioBridgeStats {
    pub running: bool,
    pub connected: bool,
    pub source: String,
    pub source_flags: u8,
    pub latency_ms: f32,
    pub jitter_ms: f32,
    pub loss_percent: f32,
    pub packets_received: u64,
    pub packets_lost: u64,
    pub packets_late: u64,
    pub underruns: u64,
    pub buffer_fill_ms: f32,
    pub target_buffer_ms: u32,
    pub volume: f32,
    pub muted: bool,
    pub channels: u8,
    pub selected_device_id: Option<String>,
    pub ip: String,
    pub port: u16,
}

struct ActiveReceiver {
    shared: Arc<SharedBridgeState>,
    rx_thread: Option<JoinHandle<()>>,
    audio_stop_tx: Option<mpsc::Sender<()>>,
    audio_thread: Option<JoinHandle<()>>,
}

impl ActiveReceiver {
    fn stop(mut self) {
        self.shared.stop_flag.store(true, Ordering::Release);
        if let Some(tx) = self.audio_stop_tx.take() {
            let _ = tx.send(());
        }
        if let Some(h) = self.rx_thread.take() {
            let _ = h.join();
        }
        if let Some(h) = self.audio_thread.take() {
            let _ = h.join();
        }
    }
}

struct AudioBridgeController {
    port: u16,
    token: String,
    target_buffer_ms: u32,
    volume: f32,
    muted: bool,
    channels: u8,
    selected_device_id: Option<String>,
    active: Option<ActiveReceiver>,
}

impl AudioBridgeController {
    fn new() -> Self {
        Self {
            port: DEFAULT_UDP_PORT,
            token: generate_token_12(),
            target_buffer_ms: 50,
            volume: 0.50,
            muted: false,
            channels: 2,
            selected_device_id: None,
            active: None,
        }
    }

    fn stop_internal(&mut self) {
        if let Some(active) = self.active.take() {
            active.stop();
        }
    }

    fn start_internal(&mut self) -> Result<(), String> {
        self.stop_internal();

        let rb = HeapRb::<i16>::new(RING_BUFFER_CAPACITY_SAMPLES);
        let (prod, cons) = rb.split();
        let shared = Arc::new(SharedBridgeState::new(
            self.target_buffer_ms,
            self.volume,
            self.muted,
            self.channels,
        ));

        let device_id_owned = self.selected_device_id.clone();
        let shared_audio = Arc::clone(&shared);
        let (ready_tx, ready_rx) = mpsc::channel::<Result<u8, String>>();
        let (audio_stop_tx, audio_stop_rx) = mpsc::channel::<()>();

        let audio_thread = thread::Builder::new()
            .name("audio-wasapi-out".into())
            .spawn(move || {
                match start_output_stream_resilient(
                    device_id_owned.as_deref(),
                    cons,
                    shared_audio,
                ) {
                    Ok((stream, ch)) => {
                        let _ = ready_tx.send(Ok(ch));
                        // Keep WASAPI stream alive until receiver stops
                        let _ = audio_stop_rx.recv();
                        drop(stream);
                    }
                    Err(e) => {
                        let _ = ready_tx.send(Err(e));
                    }
                }
            })
            .map_err(|e| format!("Failed to spawn WASAPI output thread: {e}"))?;

        match ready_rx.recv() {
            Ok(Ok(_actual_ch)) => {}
            Ok(Err(e)) => {
                let _ = audio_stop_tx.send(());
                let _ = audio_thread.join();
                return Err(e);
            }
            Err(_) => {
                let _ = audio_stop_tx.send(());
                let _ = audio_thread.join();
                return Err("WASAPI audio thread terminated unexpectedly".to_string());
            }
        }

        let rx_thread = match spawn_udp_receiver(
            self.port,
            self.token.clone(),
            prod,
            Arc::clone(&shared),
        ) {
            Ok(h) => h,
            Err(e) => {
                shared.stop_flag.store(true, Ordering::Release);
                let _ = audio_stop_tx.send(());
                let _ = audio_thread.join();
                return Err(e);
            }
        };

        self.active = Some(ActiveReceiver {
            shared,
            rx_thread: Some(rx_thread),
            audio_stop_tx: Some(audio_stop_tx),
            audio_thread: Some(audio_thread),
        });
        Ok(())
    }

    fn build_qr_data(&self) -> QrDataResponse {
        let ip = resolve_lan_ip();
        let payload = QrPairingPayload {
            ip: ip.clone(),
            port: self.port,
            token: self.token.clone(),
            sr: SAMPLE_RATE,
            ch: self.channels,
        };
        let json = serde_json::to_string(&payload).unwrap_or_default();
        let svg = QrCode::new(json.as_bytes())
            .map(|code| {
                code.render::<svg::Color>()
                    .min_dimensions(180, 180)
                    .quiet_zone(true)
                    .dark_color(svg::Color("#09090B"))
                    .light_color(svg::Color("#FFFFFF"))
                    .build()
            })
            .unwrap_or_default();

        QrDataResponse {
            running: self.active.is_some(),
            ip,
            port: self.port,
            token: self.token.clone(),
            sr: SAMPLE_RATE,
            ch: self.channels,
            json,
            svg,
        }
    }

    fn build_stats(&self) -> AudioBridgeStats {
        let ip = resolve_lan_ip();
        let running = self.active.is_some();
        if let Some(ref active) = self.active {
            let s = &active.shared;
            let pkts_rx = s.packets_received.load(Ordering::Relaxed);
            let pkts_lost = s.packets_lost.load(Ordering::Relaxed);
            let pkts_late = s.packets_late.load(Ordering::Relaxed);
            let underruns = s.underruns.load(Ordering::Relaxed);
            let jitter_us = s.jitter_us.load(Ordering::Relaxed);
            let fill_frames = s.buffer_fill_frames.load(Ordering::Relaxed);
            let last_ms = s.last_packet_epoch_ms.load(Ordering::Relaxed);
            let src_flags = s.active_source_flags.load(Ordering::Relaxed);

            let connected = last_ms > 0 && now_epoch_ms().saturating_sub(last_ms) < 2500;
            let buffer_fill_ms = (fill_frames as f32) * 1000.0 / (SAMPLE_RATE as f32);
            let jitter_ms = (jitter_us as f32) / 1000.0;
            let total = pkts_rx + pkts_lost;
            let loss_percent = if total > 0 {
                ((pkts_lost as f32) * 100.0 / (total as f32)).min(100.0)
            } else {
                0.0
            };
            let source = if !connected {
                "Waiting".to_string()
            } else if (src_flags & 0x01) == 1 {
                "Microphone".to_string()
            } else {
                "System Playback".to_string()
            };
            // End-to-end estimate: 5ms capture frame + live buffer fill
            let latency_ms = if connected {
                (5.0 + buffer_fill_ms).max(5.0)
            } else {
                0.0
            };

            AudioBridgeStats {
                running,
                connected,
                source,
                source_flags: src_flags,
                latency_ms: (latency_ms * 10.0).round() / 10.0,
                jitter_ms: (jitter_ms * 10.0).round() / 10.0,
                loss_percent: (loss_percent * 100.0).round() / 100.0,
                packets_received: pkts_rx,
                packets_lost: pkts_lost,
                packets_late: pkts_late,
                underruns,
                buffer_fill_ms: (buffer_fill_ms * 10.0).round() / 10.0,
                target_buffer_ms: self.target_buffer_ms,
                volume: self.volume,
                muted: self.muted,
                channels: self.channels,
                selected_device_id: self.selected_device_id.clone(),
                ip,
                port: self.port,
            }
        } else {
            AudioBridgeStats {
                running: false,
                connected: false,
                source: "Off".to_string(),
                source_flags: 0,
                latency_ms: 0.0,
                jitter_ms: 0.0,
                loss_percent: 0.0,
                packets_received: 0,
                packets_lost: 0,
                packets_late: 0,
                underruns: 0,
                buffer_fill_ms: 0.0,
                target_buffer_ms: self.target_buffer_ms,
                volume: self.volume,
                muted: self.muted,
                channels: self.channels,
                selected_device_id: self.selected_device_id.clone(),
                ip,
                port: self.port,
            }
        }
    }
}

static CONTROLLER: OnceLock<Mutex<AudioBridgeController>> = OnceLock::new();

fn controller() -> &'static Mutex<AudioBridgeController> {
    CONTROLLER.get_or_init(|| Mutex::new(AudioBridgeController::new()))
}

pub fn get_qr_data() -> QrDataResponse {
    controller()
        .lock()
        .map(|g| g.build_qr_data())
        .unwrap_or_else(|_| QrDataResponse {
            running: false,
            ip: resolve_lan_ip(),
            port: DEFAULT_UDP_PORT,
            token: String::new(),
            sr: SAMPLE_RATE,
            ch: 2,
            json: String::new(),
            svg: String::new(),
        })
}

pub fn regenerate_session_token() -> Result<QrDataResponse, String> {
    let mut guard = controller()
        .lock()
        .map_err(|_| "Audio bridge lock poisoned".to_string())?;
    guard.token = generate_token_12();
    if guard.active.is_some() {
        guard.start_internal()?;
    }
    Ok(guard.build_qr_data())
}

pub fn list_devices() -> Result<Vec<AudioDeviceInfo>, String> {
    list_output_devices()
}

pub fn start_receiver() -> Result<QrDataResponse, String> {
    let mut guard = controller()
        .lock()
        .map_err(|_| "Audio bridge lock poisoned".to_string())?;
    if guard.active.is_none() {
        guard.start_internal()?;
    }
    Ok(guard.build_qr_data())
}

pub fn stop_receiver() {
    if let Ok(mut guard) = controller().lock() {
        guard.stop_internal();
    }
}

pub fn set_output_device(device_id: Option<String>) -> Result<AudioBridgeStats, String> {
    let mut guard = controller()
        .lock()
        .map_err(|_| "Audio bridge lock poisoned".to_string())?;
    let cleaned = device_id.and_then(|s| {
        let t = s.trim().to_string();
        if t.is_empty() {
            None
        } else {
            Some(t)
        }
    });
    guard.selected_device_id = cleaned;
    if guard.active.is_some() {
        guard.start_internal()?;
    }
    Ok(guard.build_stats())
}

pub fn set_channel_mode(channels: u8) -> Result<QrDataResponse, String> {
    let ch = if channels == 1 { 1 } else { 2 };
    let mut guard = controller()
        .lock()
        .map_err(|_| "Audio bridge lock poisoned".to_string())?;
    guard.channels = ch;
    Ok(guard.build_qr_data())
}

pub fn set_buffer_ms(ms: u32) -> AudioBridgeStats {
    let clamped = ms.clamp(10, 120);
    if let Ok(mut guard) = controller().lock() {
        guard.target_buffer_ms = clamped;
        if let Some(ref active) = guard.active {
            active
                .shared
                .target_buffer_ms
                .store(clamped, Ordering::Relaxed);
        }
        return guard.build_stats();
    }
    get_stats()
}

pub fn set_volume(volume: f32) -> AudioBridgeStats {
    let clamped = volume.clamp(0.0, 1.0);
    if let Ok(mut guard) = controller().lock() {
        guard.volume = clamped;
        if let Some(ref active) = guard.active {
            active.shared.set_volume(clamped);
        }
        return guard.build_stats();
    }
    get_stats()
}

pub fn set_muted(muted: bool) -> AudioBridgeStats {
    if let Ok(mut guard) = controller().lock() {
        guard.muted = muted;
        if let Some(ref active) = guard.active {
            active.shared.muted.store(muted, Ordering::Relaxed);
        }
        return guard.build_stats();
    }
    get_stats()
}

pub fn get_stats() -> AudioBridgeStats {
    controller()
        .lock()
        .map(|g| g.build_stats())
        .unwrap_or_else(|_| AudioBridgeStats {
            running: false,
            connected: false,
            source: "Off".to_string(),
            source_flags: 0,
            latency_ms: 0.0,
            jitter_ms: 0.0,
            loss_percent: 0.0,
            packets_received: 0,
            packets_lost: 0,
            packets_late: 0,
            underruns: 0,
            buffer_fill_ms: 0.0,
            target_buffer_ms: 50,
            volume: 0.50,
            muted: false,
            channels: 2,
            selected_device_id: None,
            ip: resolve_lan_ip(),
            port: DEFAULT_UDP_PORT,
        })
}
