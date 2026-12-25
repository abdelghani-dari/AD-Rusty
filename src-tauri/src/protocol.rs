use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, AtomicU8, Ordering};

pub const PACKET_MAGIC: [u8; 4] = *b"RFA1";
pub const HEADER_SIZE: usize = 20;
pub const MAX_UDP_PACKET_BYTES: usize = 1472;
pub const SAMPLE_RATE: u32 = 48_000;
pub const DEFAULT_UDP_PORT: u16 = 48720;

#[inline]
pub fn fnv1a_32(bytes: &[u8]) -> u32 {
    let mut hash: u32 = 0x811c_9dc5;
    for &b in bytes {
        hash ^= b as u32;
        hash = hash.wrapping_mul(0x0100_0193);
    }
    hash
}

#[derive(Debug, Clone, Copy)]
pub struct PacketHeader {
    pub token_hash: u32,
    pub seq: u32,
    pub timestamp_us: u32,
    pub channels: u8,
    pub flags: u8,
    pub payload_len: u16,
}

impl PacketHeader {
    #[inline]
    pub fn parse(buf: &[u8]) -> Option<Self> {
        if buf.len() < HEADER_SIZE || buf[0..4] != PACKET_MAGIC {
            return None;
        }
        let token_hash = u32::from_be_bytes([buf[4], buf[5], buf[6], buf[7]]);
        let seq = u32::from_be_bytes([buf[8], buf[9], buf[10], buf[11]]);
        let timestamp_us = u32::from_be_bytes([buf[12], buf[13], buf[14], buf[15]]);
        let channels = buf[16];
        let flags = buf[17];
        let payload_len = u16::from_be_bytes([buf[18], buf[19]]);

        if (channels != 1 && channels != 2)
            || payload_len == 0
            || (payload_len as usize) % (2 * channels as usize) != 0
            || HEADER_SIZE + (payload_len as usize) > buf.len()
        {
            return None;
        }

        Some(Self {
            token_hash,
            seq,
            timestamp_us,
            channels,
            flags,
            payload_len,
        })
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct QrPairingPayload {
    pub ip: String,
    pub port: u16,
    pub token: String,
    pub sr: u32,
    pub ch: u8,
}

pub struct SharedBridgeState {
    pub stop_flag: AtomicBool,
    pub target_buffer_ms: AtomicU32,
    pub volume_bits: AtomicU32,
    pub muted: AtomicBool,
    pub output_channels: AtomicU8,
    pub active_source_flags: AtomicU8,
    pub packets_received: AtomicU64,
    pub packets_lost: AtomicU64,
    pub packets_late: AtomicU64,
    pub underruns: AtomicU64,
    pub jitter_us: AtomicU32,
    pub buffer_fill_frames: AtomicU32,
    pub last_packet_epoch_ms: AtomicU64,
}

impl SharedBridgeState {
    pub fn new(target_buffer_ms: u32, volume: f32, muted: bool, output_channels: u8) -> Self {
        Self {
            stop_flag: AtomicBool::new(false),
            target_buffer_ms: AtomicU32::new(target_buffer_ms.clamp(10, 120)),
            volume_bits: AtomicU32::new(volume.clamp(0.0, 1.0).to_bits()),
            muted: AtomicBool::new(muted),
            output_channels: AtomicU8::new(output_channels),
            active_source_flags: AtomicU8::new(0),
            packets_received: AtomicU64::new(0),
            packets_lost: AtomicU64::new(0),
            packets_late: AtomicU64::new(0),
            underruns: AtomicU64::new(0),
            jitter_us: AtomicU32::new(0),
            buffer_fill_frames: AtomicU32::new(0),
            last_packet_epoch_ms: AtomicU64::new(0),
        }
    }

    #[inline]
    pub fn set_volume(&self, v: f32) {
        self.volume_bits
            .store(v.clamp(0.0, 1.0).to_bits(), Ordering::Relaxed);
    }

    #[inline]
    pub fn volume(&self) -> f32 {
        f32::from_bits(self.volume_bits.load(Ordering::Relaxed))
    }
}
