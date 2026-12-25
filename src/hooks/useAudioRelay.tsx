import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { RustySessionApi } from './useRustySession';
import type { PeerRole } from '../types/rusty';
import { getAndroidNativeBridge } from '../lib/nativePermissions';

export type RelaySourceRole = 'phone' | 'pc';
export type RelayCaptureMode = 'system' | 'mic';
export type RelayStatus = 'Off' | 'Connecting' | 'Live' | 'Error';

export interface AudioRelayContextValue {
  resolvedRole: RelaySourceRole;
  relayOn: boolean;
  relaySource: RelaySourceRole;
  receivingFrom: RelaySourceRole | null;
  setRelaySource: (source: RelaySourceRole) => void;
  relayCaptureMode: RelayCaptureMode;
  setRelayCaptureMode: (mode: RelayCaptureMode) => void;
  relayLatencyMs: number;
  setRelayLatencyMs: (ms: number) => void;
  relayRawStudio: boolean;
  setRelayRawStudio: (raw: boolean) => void;
  relayStatus: RelayStatus;
  relayHint: string | null;
  toggleRelay: () => void;
  stopRelay: () => void;
}

const AudioRelayContext = createContext<AudioRelayContextValue | null>(null);

function decodeBase64ToBytes(b64: string): Uint8Array {
  const bin = window.atob(b64);
  const len = bin.length;
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function encodeBytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return window.btoa(bin);
}

function getAudioContextCtor(): typeof AudioContext | null {
  return (
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext ||
    null
  );
}

export const AudioRelayProvider: React.FC<{
  session: RustySessionApi;
  selfRole: PeerRole;
  children: React.ReactNode;
}> = ({ session, selfRole, children }) => {
  const resolvedRole: RelaySourceRole = selfRole === 'mobile' ? 'phone' : 'pc';
  const mySenderRole: PeerRole = resolvedRole === 'phone' ? 'mobile' : 'pc';

  const [relayOn, setRelayOn] = useState(false);
  // Single-direction default locked to current device: PC streams PC→Phone, Phone streams Phone→PC
  const [relaySource, setRelaySourceState] = useState<RelaySourceRole>(resolvedRole);
  const [receivingFrom, setReceivingFrom] = useState<RelaySourceRole | null>(null);
  const [relayCaptureMode, setRelayCaptureModeState] = useState<RelayCaptureMode>('system');
  const [relayLatencyMs, setRelayLatencyMsState] = useState(40);
  const [relayRawStudio, setRelayRawStudio] = useState(true);
  const [relayStatus, setRelayStatus] = useState<RelayStatus>('Off');
  const [relayHint, setRelayHint] = useState<string | null>(null);

  const captureStreamRef = useRef<MediaStream | null>(null);
  const captureCtxRef = useRef<AudioContext | null>(null);
  const captureProcRef = useRef<ScriptProcessorNode | null>(null);
  const nativePcmCleanupRef = useRef<(() => void) | null>(null);
  const wasapiActiveRef = useRef(false);

  const rxCtxRef = useRef<AudioContext | null>(null);
  const rxNextTimeRef = useRef<number>(0);
  const rxIdleTimerRef = useRef<number | null>(null);
  const isSendingRef = useRef(false);

  const sessionRef = useRef(session);
  sessionRef.current = session;
  const subscribeWebRtc = session.subscribeWebRtc;
  const subscribeAudioPcm = session.subscribeAudioPcm;

  const relayLatencyRef = useRef(relayLatencyMs);
  relayLatencyRef.current = relayLatencyMs;
  const relayRawRef = useRef(relayRawStudio);
  relayRawRef.current = relayRawStudio;
  const relayCaptureModeRef = useRef(relayCaptureMode);
  relayCaptureModeRef.current = relayCaptureMode;

  useEffect(() => {
    setRelaySourceState(resolvedRole);
  }, [resolvedRole]);

  const ensureReceiverAudioCtx = useCallback((): AudioContext | null => {
    const Ctor = getAudioContextCtor();
    if (!Ctor) return null;
    if (!rxCtxRef.current || rxCtxRef.current.state === 'closed') {
      rxCtxRef.current = new Ctor({ latencyHint: 'interactive' });
      rxNextTimeRef.current = 0;
    }
    if (rxCtxRef.current.state === 'suspended') {
      void rxCtxRef.current.resume().catch(() => {});
    }
    return rxCtxRef.current;
  }, []);

  // Unlock receiver AudioContext on first user gesture so incoming audio plays instantaneously
  useEffect(() => {
    const unlock = () => {
      if (rxCtxRef.current && rxCtxRef.current.state === 'suspended') {
        void rxCtxRef.current.resume().catch(() => {});
      }
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('touchstart', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('touchstart', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  const stopCaptureOnly = useCallback(() => {
    isSendingRef.current = false;

    if (nativePcmCleanupRef.current) {
      nativePcmCleanupRef.current();
      nativePcmCleanupRef.current = null;
    }

    if (resolvedRole === 'phone') {
      try {
        getAndroidNativeBridge()?.stopSystemAudioCapture?.();
      } catch {
        // Ignore
      }
    }

    if (wasapiActiveRef.current) {
      wasapiActiveRef.current = false;
      const base = sessionRef.current.serverOrigin || '';
      void fetch(`${base}/api/audio/relay/stop`, { method: 'POST' }).catch(() => {});
    }

    if (captureProcRef.current) {
      try {
        captureProcRef.current.onaudioprocess = null;
        captureProcRef.current.disconnect();
      } catch {
        // Ignore
      }
      captureProcRef.current = null;
    }

    if (captureCtxRef.current) {
      try {
        void captureCtxRef.current.close();
      } catch {
        // Ignore
      }
      captureCtxRef.current = null;
    }

    if (captureStreamRef.current) {
      captureStreamRef.current.getTracks().forEach((t) => t.stop());
      captureStreamRef.current = null;
    }
  }, [resolvedRole]);

  const stopReceiverOnly = useCallback(() => {
    if (rxIdleTimerRef.current) {
      window.clearTimeout(rxIdleTimerRef.current);
      rxIdleTimerRef.current = null;
    }
    rxNextTimeRef.current = 0;
    setReceivingFrom(null);
  }, []);

  const stopRelayLocal = useCallback(
    (notifyPeer = false) => {
      stopCaptureOnly();
      stopReceiverOnly();
      setRelayOn(false);
      setRelayStatus('Off');
      setRelayHint(null);
      setRelaySourceState(resolvedRole);
      if (notifyPeer) {
        sessionRef.current.sendWebRtcSignal({
          channel: 'audio_relay',
          signalType: 'stop',
          senderRole: mySenderRole,
        });
      }
    },
    [mySenderRole, resolvedRole, stopCaptureOnly, stopReceiverOnly]
  );

  // Stream any MediaStream (Microphone or browser getDisplayMedia) as 21ms stereo 16-bit PCM over LAN WebSocket
  const streamMediaStreamOverWs = useCallback(
    async (stream: MediaStream) => {
      const Ctor = getAudioContextCtor();
      if (!Ctor) throw new Error('AudioContext unavailable');

      captureStreamRef.current = stream;
      const ctx = new Ctor({ sampleRate: 48000, latencyHint: 'interactive' });
      captureCtxRef.current = ctx;
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }

      const source = ctx.createMediaStreamSource(stream);
      const proc = ctx.createScriptProcessor(1024, 2, 2);
      captureProcRef.current = proc;

      const sr = Math.round(ctx.sampleRate || 48000);
      const silentGain = ctx.createGain();
      silentGain.gain.value = 0;

      proc.onaudioprocess = (ev) => {
        if (!isSendingRef.current) return;
        const left = ev.inputBuffer.getChannelData(0);
        const right = ev.inputBuffer.numberOfChannels > 1 ? ev.inputBuffer.getChannelData(1) : left;
        const frames = left.length;
        const bytes = new Uint8Array(frames * 4);
        const view = new DataView(bytes.buffer);
        let peak = 0;
        for (let i = 0; i < frames; i++) {
          const l = Math.max(-1, Math.min(1, left[i]));
          const r = Math.max(-1, Math.min(1, right[i]));
          const abs = Math.max(Math.abs(l), Math.abs(r));
          if (abs > peak) peak = abs;
          view.setInt16(i * 4, Math.round(l * 32767), true);
          view.setInt16(i * 4 + 2, Math.round(r * 32767), true);
        }
        if (peak < 0.0004) return;
        sessionRef.current.sendAudioPcm({
          sampleRate: sr,
          channels: 2,
          pcm: encodeBytesToBase64(bytes),
        });
      };

      source.connect(proc);
      proc.connect(silentGain);
      silentGain.connect(ctx.destination);
      isSendingRef.current = true;
      setRelayStatus('Live');
    },
    []
  );

  // Android 10+ native System Audio Playback Capture -> direct LAN WebSocket PCM (zero WebRTC overhead)
  const startAndroidNativeSystemCapture = useCallback(async (): Promise<boolean> => {
    const bridge = getAndroidNativeBridge();
    if (!bridge?.supportsSystemAudioCapture?.() || !bridge.startSystemAudioCapture) {
      return false;
    }

    return new Promise<boolean>((resolve) => {
      let settled = false;

      const onPcm = (ev: Event) => {
        if (!isSendingRef.current) return;
        const detail = (
          ev as CustomEvent<string | { pcm?: string; sampleRate?: number; channels?: number }>
        ).detail;
        const b64 = typeof detail === 'string' ? detail : detail?.pcm || '';
        if (!b64) return;
        const sampleRate =
          typeof detail === 'object' && detail?.sampleRate ? detail.sampleRate : 48000;
        const channels = typeof detail === 'object' && detail?.channels ? detail.channels : 2;
        sessionRef.current.sendAudioPcm({
          sampleRate,
          channels,
          pcm: b64,
        });
      };

      const onState = (ev: Event) => {
        const detail = (ev as CustomEvent<{ active?: boolean; error?: string }>).detail;
        if (detail?.active) {
          isSendingRef.current = true;
          setRelayStatus('Live');
          setRelayHint('Streaming Phone System Audio to PC');
          if (!settled) {
            settled = true;
            resolve(true);
          }
        } else {
          if (!settled) {
            settled = true;
            if (detail?.error) setRelayHint(detail.error);
            stopCaptureOnly();
            resolve(false);
          } else {
            stopRelayLocal(true);
          }
        }
      };

      window.addEventListener('ad-rusty-system-audio-pcm', onPcm);
      window.addEventListener('ad-rusty-system-audio-state', onState);
      nativePcmCleanupRef.current = () => {
        window.removeEventListener('ad-rusty-system-audio-pcm', onPcm);
        window.removeEventListener('ad-rusty-system-audio-state', onState);
      };

      setRelayHint('Approve screen/audio capture prompt on phone');
      bridge.startSystemAudioCapture?.();
    });
  }, [stopCaptureOnly, stopRelayLocal]);

  const startRelaySender = useCallback(
    async (rawStudio: boolean, captureMode: RelayCaptureMode) => {
      stopRelayLocal(false);
      setRelayOn(true);
      setRelaySourceState(resolvedRole);
      setRelayStatus('Connecting');
      setRelayHint(null);

      try {
        // 1. PHONE -> PC System Audio (Android 10+ native AudioPlaybackCapture)
        if (resolvedRole === 'phone' && captureMode === 'system') {
          const bridge = getAndroidNativeBridge();
          if (bridge?.supportsSystemAudioCapture?.() && bridge.startSystemAudioCapture) {
            const started = await startAndroidNativeSystemCapture();
            if (started) return;
            setRelayStatus('Error');
            setRelayOn(false);
            setRelayHint((prev) =>
              prev && prev !== 'Approve screen/audio capture prompt on phone'
                ? prev
                : 'Approve the audio capture prompt to share Phone output'
            );
            return;
          }
          setRelayStatus('Error');
          setRelayOn(false);
          setRelayHint(
            bridge
              ? 'Update to the latest AD Rusty APK for Phone System Audio, or switch to Microphone'
              : 'Install the AD Rusty Android app for System Audio, or switch to Microphone'
          );
          return;
        }

        // 2. PC -> PHONE System Audio (Native Windows WASAPI Loopback first, then browser fallback)
        if (resolvedRole === 'pc' && captureMode === 'system') {
          const base = sessionRef.current.serverOrigin || '';
          try {
            const res = await fetch(`${base}/api/audio/relay/start`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                roomId: sessionRef.current.roomId,
                token: sessionRef.current.token,
              }),
            });
            if (res.ok) {
              const data = (await res.json()) as { ok?: boolean };
              if (data.ok) {
                wasapiActiveRef.current = true;
                isSendingRef.current = true;
                setRelayStatus('Live');
                setRelayHint('Streaming PC System Audio to Phone');
                return;
              }
            }
          } catch {
            // Fall through to browser display capture fallback
          }

          if (navigator.mediaDevices?.getDisplayMedia) {
            try {
              const disp = await navigator.mediaDevices.getDisplayMedia({
                video: true,
                audio: {
                  echoCancellation: !rawStudio,
                  noiseSuppression: !rawStudio,
                  autoGainControl: !rawStudio,
                },
              });
              disp.getVideoTracks().forEach((t) => t.stop());
              if (disp.getAudioTracks().length > 0) {
                const audioOnly = new MediaStream(disp.getAudioTracks());
                setRelayHint('Streaming PC System Audio to Phone');
                await streamMediaStreamOverWs(audioOnly);
                return;
              }
            } catch {
              // Fall through to error
            }
          }
          setRelayStatus('Error');
          setRelayOn(false);
          setRelayHint('Could not capture PC System Audio — check Windows audio output');
          return;
        }

        // 3. Direct Microphone Mode (Phone Mic -> PC, or PC Mic -> Phone)
        if (navigator.mediaDevices?.getUserMedia) {
          const micStream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: !rawStudio,
              noiseSuppression: !rawStudio,
              autoGainControl: !rawStudio,
              channelCount: 2,
              sampleRate: 48000,
            },
          });
          setRelayHint(
            resolvedRole === 'phone' ? 'Streaming Phone Mic to PC' : 'Streaming PC Mic to Phone'
          );
          await streamMediaStreamOverWs(micStream);
          return;
        }

        setRelayStatus('Error');
        setRelayOn(false);
        setRelayHint('Allow microphone permission to stream audio');
      } catch {
        stopCaptureOnly();
        setRelayStatus('Error');
        setRelayOn(false);
        setRelayHint('Allow audio capture permission and try again');
      }
    },
    [
      resolvedRole,
      startAndroidNativeSystemCapture,
      stopCaptureOnly,
      stopRelayLocal,
      streamMediaStreamOverWs,
    ]
  );

  // Persistent app-wide low-latency LAN PCM audio receiver (40ms target jitter buffer)
  useEffect(() => {
    return subscribeAudioPcm((packet) => {
      if (packet.senderRole === mySenderRole) return;
      if (isSendingRef.current) return;

      const ctx = ensureReceiverAudioCtx();
      if (!ctx) return;

      try {
        const bytes = decodeBase64ToBytes(packet.pcm);
        const channels = packet.channels === 1 ? 1 : 2;
        const bytesPerFrame = channels * 2;
        const frames = Math.floor(bytes.byteLength / bytesPerFrame);
        if (frames <= 0) return;

        const sr = Math.max(8000, Math.min(96000, packet.sampleRate || 48000));
        const view = new DataView(bytes.buffer, bytes.byteOffset, frames * bytesPerFrame);
        const buffer = ctx.createBuffer(channels, frames, sr);
        if (channels === 2) {
          const left = buffer.getChannelData(0);
          const right = buffer.getChannelData(1);
          for (let i = 0; i < frames; i++) {
            left[i] = view.getInt16(i * 4, true) / 32768;
            right[i] = view.getInt16(i * 4 + 2, true) / 32768;
          }
        } else {
          const mono = buffer.getChannelData(0);
          for (let i = 0; i < frames; i++) {
            mono[i] = view.getInt16(i * 2, true) / 32768;
          }
        }

        const src = ctx.createBufferSource();
        src.buffer = buffer;
        src.connect(ctx.destination);

        const now = ctx.currentTime;
        const targetLead = Math.max(0.015, relayLatencyRef.current / 1000);
        if (rxNextTimeRef.current < now + 0.004 || rxNextTimeRef.current > now + targetLead + 0.14) {
          rxNextTimeRef.current = now + targetLead;
        }
        src.start(rxNextTimeRef.current);
        rxNextTimeRef.current += buffer.duration;

        const fromRole: RelaySourceRole = packet.senderRole === 'mobile' ? 'phone' : 'pc';
        setReceivingFrom((prev) => (prev === fromRole ? prev : fromRole));
        setRelayOn(true);
        setRelayStatus('Live');
        setRelayHint(
          fromRole === 'phone' ? 'Playing Phone Audio on PC' : 'Playing PC Audio on Phone'
        );

        if (rxIdleTimerRef.current) window.clearTimeout(rxIdleTimerRef.current);
        rxIdleTimerRef.current = window.setTimeout(() => {
          if (!isSendingRef.current) {
            setReceivingFrom(null);
            setRelayOn(false);
            setRelayStatus('Off');
            setRelayHint(null);
          }
        }, 4000);
      } catch {
        // Ignore malformed frame
      }
    });
  }, [ensureReceiverAudioCtx, mySenderRole, subscribeAudioPcm]);

  // Listen for peer stop signals
  useEffect(() => {
    return subscribeWebRtc((sig) => {
      if (sig.channel !== 'audio_relay') return;
      if (sig.senderRole === mySenderRole) return;
      if (sig.signalType === 'stop') {
        stopRelayLocal(false);
      }
    });
  }, [mySenderRole, stopRelayLocal, subscribeWebRtc]);

  const stopRelayLocalRef = useRef(stopRelayLocal);
  stopRelayLocalRef.current = stopRelayLocal;

  useEffect(() => {
    return () => {
      stopRelayLocalRef.current(false);
      if (rxCtxRef.current) {
        try {
          void rxCtxRef.current.close();
        } catch {
          // Ignore
        }
        rxCtxRef.current = null;
      }
    };
  }, []);

  const setRelayLatencyMs = useCallback((ms: number) => {
    const clamped = Math.max(10, Math.min(160, Math.round(ms)));
    relayLatencyRef.current = clamped;
    setRelayLatencyMsState(clamped);
  }, []);

  const setRelaySource = useCallback(
    (_next: RelaySourceRole) => {
      // Single-direction: each device always shares its own audio out to the paired device
      setRelaySourceState(resolvedRole);
    },
    [resolvedRole]
  );

  const setRelayCaptureMode = useCallback(
    (next: RelayCaptureMode) => {
      setRelayCaptureModeState(next);
      relayCaptureModeRef.current = next;
      if (relayOn && isSendingRef.current) {
        void startRelaySender(relayRawRef.current, next);
      }
    },
    [relayOn, startRelaySender]
  );

  const toggleRelay = useCallback(() => {
    if (relayOn) {
      stopRelayLocal(true);
      return;
    }
    ensureReceiverAudioCtx();
    void startRelaySender(relayRawRef.current, relayCaptureModeRef.current);
  }, [ensureReceiverAudioCtx, relayOn, startRelaySender, stopRelayLocal]);

  const stopRelay = useCallback(() => {
    stopRelayLocal(true);
  }, [stopRelayLocal]);

  return (
    <AudioRelayContext.Provider
      value={{
        resolvedRole,
        relayOn,
        relaySource,
        receivingFrom,
        setRelaySource,
        relayCaptureMode,
        setRelayCaptureMode,
        relayLatencyMs,
        setRelayLatencyMs,
        relayRawStudio,
        setRelayRawStudio,
        relayStatus,
        relayHint,
        toggleRelay,
        stopRelay,
      }}
    >
      {children}
    </AudioRelayContext.Provider>
  );
};

export function useAudioRelay(): AudioRelayContextValue {
  const ctx = useContext(AudioRelayContext);
  if (!ctx) {
    throw new Error('useAudioRelay must be used within AudioRelayProvider');
  }
  return ctx;
}
