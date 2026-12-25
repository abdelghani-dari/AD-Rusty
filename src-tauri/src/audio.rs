use crate::protocol::{SharedBridgeState, SAMPLE_RATE};
use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{BufferSize, Device, SampleFormat, SampleRate, Stream, StreamConfig};
use ringbuf::traits::{Consumer, Observer};
use ringbuf::HeapCons;
use serde::Serialize;
use std::sync::atomic::Ordering;
use std::sync::Arc;

pub const RING_BUFFER_CAPACITY_SAMPLES: usize = (SAMPLE_RATE as usize / 2) * 2;

#[derive(Debug, Clone, Serialize)]
pub struct AudioDeviceInfo {
    pub id: String,
    pub name: String,
    pub is_default: bool,
}

pub fn list_output_devices() -> Result<Vec<AudioDeviceInfo>, String> {
    let host = cpal::default_host();
    let default_name = host
        .default_output_device()
        .and_then(|d| d.name().ok())
        .unwrap_or_default();

    let devices = host
        .output_devices()
        .map_err(|e| format!("Failed to enumerate WASAPI output devices: {e}"))?;

    let mut result = Vec::new();
    for (idx, dev) in devices.enumerate() {
        let name = dev
            .name()
            .unwrap_or_else(|_| format!("Output Device {}", idx + 1));
        let is_default = !default_name.is_empty() && name == default_name;
        result.push(AudioDeviceInfo {
            id: name.clone(),
            name,
            is_default,
        });
    }

    if result.is_empty() {
        return Err("No audio output devices found on this PC.".into());
    }

    result.sort_by(|a, b| b.is_default.cmp(&a.is_default).then(a.name.cmp(&b.name)));
    Ok(result)
}

fn find_device(device_id: Option<&str>) -> Result<Device, String> {
    let host = cpal::default_host();
    if let Some(target) = device_id {
        if let Ok(devices) = host.output_devices() {
            for dev in devices {
                if dev.name().ok().as_deref() == Some(target) {
                    return Ok(dev);
                }
            }
        }
    }
    host.default_output_device()
        .ok_or_else(|| "No default WASAPI output device available.".to_string())
}

struct PlaybackCursor {
    cons: HeapCons<i16>,
    state: Arc<SharedBridgeState>,
    channels: usize,
    priming: bool,
    smoothed_gain: f32,
    last_frame: [f32; 2],
}

impl PlaybackCursor {
    #[inline]
    fn prepare_block(&mut self) -> f32 {
        let target_ms = self
            .state
            .target_buffer_ms
            .load(Ordering::Relaxed)
            .clamp(10, 120) as usize;
        let target_samples = (SAMPLE_RATE as usize * target_ms / 1000) * self.channels;
        let max_samples = target_samples + ((SAMPLE_RATE as usize * 35 / 1000) * self.channels);
        let available = self.cons.occupied_len();

        if self.priming {
            let prime_threshold = ((target_samples * 3) / 4).max(self.channels * 240);
            if available >= prime_threshold {
                self.priming = false;
            }
        } else if available > max_samples {
            let excess_frames = ((available - target_samples) / self.channels) / 2;
            if excess_frames > 0 {
                let _ = self.cons.skip(excess_frames * self.channels);
            }
        }

        if self.state.muted.load(Ordering::Relaxed) {
            0.0
        } else {
            self.state.volume()
        }
    }

    #[inline]
    fn pull_frame(&mut self, target_gain: f32, out: &mut [f32; 2]) {
        self.smoothed_gain += (target_gain - self.smoothed_gain) * 0.015;

        if self.priming {
            for ch in 0..self.channels {
                self.last_frame[ch] *= 0.985;
                out[ch] = self.last_frame[ch];
            }
            return;
        }

        if self.cons.occupied_len() < self.channels {
            self.priming = true;
            self.state.underruns.fetch_add(1, Ordering::Relaxed);
            for ch in 0..self.channels {
                self.last_frame[ch] *= 0.985;
                out[ch] = self.last_frame[ch];
            }
            return;
        }

        for ch in 0..self.channels {
            let raw = self.cons.try_pop().unwrap_or(0) as f32 / 32768.0;
            let sample = (raw * self.smoothed_gain).clamp(-1.0, 1.0);
            self.last_frame[ch] = sample;
            out[ch] = sample;
        }
    }

    #[inline]
    fn publish_fill(&self) {
        let frames = (self.cons.occupied_len() / self.channels) as u32;
        self.state.buffer_fill_frames.store(frames, Ordering::Relaxed);
    }
}

pub fn start_output_stream_resilient(
    device_id: Option<&str>,
    cons: HeapCons<i16>,
    state: Arc<SharedBridgeState>,
) -> Result<(Stream, u8), String> {
    let device = find_device(device_id)?;
    let default_cfg = device
        .default_output_config()
        .map_err(|e| format!("Failed to query default output config: {e}"))?;

    let sample_format = default_cfg.sample_format();
    let channels = default_cfg.channels().clamp(1, 2);
    state.output_channels.store(channels as u8, Ordering::Relaxed);

    let config = StreamConfig {
        channels,
        sample_rate: SampleRate(SAMPLE_RATE),
        buffer_size: BufferSize::Default,
    };

    let ch_usize = channels as usize;
    let mut cursor = PlaybackCursor {
        cons,
        state: Arc::clone(&state),
        channels: ch_usize,
        priming: true,
        smoothed_gain: if state.muted.load(Ordering::Relaxed) {
            0.0
        } else {
            state.volume()
        },
        last_frame: [0.0; 2],
    };

    let err_fn = |err| eprintln!("[audio-bridge] WASAPI stream error: {err}");

    let stream = match sample_format {
        SampleFormat::F32 => device
            .build_output_stream(
                &config,
                move |data: &mut [f32], _: &cpal::OutputCallbackInfo| {
                    let target_gain = cursor.prepare_block();
                    let mut frame_buf = [0.0f32; 2];
                    for chunk in data.chunks_exact_mut(ch_usize) {
                        cursor.pull_frame(target_gain, &mut frame_buf);
                        for ch in 0..ch_usize {
                            chunk[ch] = frame_buf[ch];
                        }
                    }
                    cursor.publish_fill();
                },
                err_fn,
                None,
            )
            .map_err(|e| format!("Failed to build F32 WASAPI stream: {e}"))?,
        SampleFormat::I16 => device
            .build_output_stream(
                &config,
                move |data: &mut [i16], _: &cpal::OutputCallbackInfo| {
                    let target_gain = cursor.prepare_block();
                    let mut frame_buf = [0.0f32; 2];
                    for chunk in data.chunks_exact_mut(ch_usize) {
                        cursor.pull_frame(target_gain, &mut frame_buf);
                        for ch in 0..ch_usize {
                            chunk[ch] = (frame_buf[ch] * 32767.0) as i16;
                        }
                    }
                    cursor.publish_fill();
                },
                err_fn,
                None,
            )
            .map_err(|e| format!("Failed to build I16 WASAPI stream: {e}"))?,
        SampleFormat::U16 => device
            .build_output_stream(
                &config,
                move |data: &mut [u16], _: &cpal::OutputCallbackInfo| {
                    let target_gain = cursor.prepare_block();
                    let mut frame_buf = [0.0f32; 2];
                    for chunk in data.chunks_exact_mut(ch_usize) {
                        cursor.pull_frame(target_gain, &mut frame_buf);
                        for ch in 0..ch_usize {
                            let norm = (frame_buf[ch] * 0.5 + 0.5).clamp(0.0, 1.0);
                            chunk[ch] = (norm * u16::MAX as f32) as u16;
                        }
                    }
                    cursor.publish_fill();
                },
                err_fn,
                None,
            )
            .map_err(|e| format!("Failed to build U16 WASAPI stream: {e}"))?,
        other => return Err(format!("Unsupported WASAPI sample format: {other:?}")),
    };

    stream
        .play()
        .map_err(|e| format!("Failed to start WASAPI playback stream: {e}"))?;
    Ok((stream, channels as u8))
}
