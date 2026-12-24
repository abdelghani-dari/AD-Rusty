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

function tuneOpusSdp(sdp: string, rawStudio: boolean): string {
  if (!rawStudio || !sdp) return sdp;
  return sdp.replace(
    /a=fmtp:(\d+) ([^\r\n]*minptime=10[^\r\n]*)/g,
    (_m, pt: string, params: string) => {
      let next = params;
      if (!next.includes('stereo=1')) next += ';stereo=1';
      if (!next.includes('sprop-stereo=1')) next += ';sprop-stereo=1';
      if (!next.includes('maxaveragebitrate=')) next += ';maxaveragebitrate=128000';
      return `a=fmtp:${pt} ${next}`;
    }
  );
}

function decodeBase64ToBytes(b64: string): Uint8Array {
  const bin = window.atob(b64);
  const len = bin.length;
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export const AudioRelayProvider: React.FC<{
  session: RustySessionApi;
  selfRole: PeerRole;
  children: React.ReactNode;
}> = ({ session, selfRole, children }) => {
  const resolvedRole: RelaySourceRole = selfRole === 'mobile' ? 'phone' : 'pc';
  const mySenderRole: PeerRole = resolvedRole === 'phone' ? 'mobile' : 'pc';

  const [relayOn, setRelayOn] = useState(false);
  const [relaySource, setRelaySourceState] = useState<RelaySourceRole>('phone');
  const [relayCaptureMode, setRelayCaptureModeState] = useState<RelayCaptureMode>('system');
  const [relayLatencyMs, setRelayLatencyMsState] = useState(40);
  const [relayRawStudio, setRelayRawStudio] = useState(true);
  const [relayStatus, setRelayStatus] = useState<RelayStatus>('Off');
  const [relayHint, setRelayHint] = useState<string | null>(null);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const nativeAudioCtxRef = useRef<AudioContext | null>(null);
  const nativeNextTimeRef = useRef<number>(0);
  const nativePcmCleanupRef = useRef<(() => void) | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);

  const sessionRef = useRef(session);
  sessionRef.current = session;
  const subscribeWebRtc = session.subscribeWebRtc;

  const relayLatencyRef = useRef(relayLatencyMs);
  relayLatencyRef.current = relayLatencyMs;
  const relayRawRef = useRef(relayRawStudio);
  relayRawRef.current = relayRawStudio;
  const relayCaptureModeRef = useRef(relayCaptureMode);
  relayCaptureModeRef.current = relayCaptureMode;

  const applyReceiverLatency = useCallback((pc: RTCPeerConnection, ms: number) => {
    const sec = Math.max(0.01, ms / 1000);
    for (const rx of pc.getReceivers()) {
      const r = rx as RTCRtpReceiver & {
        playoutDelayHint?: number;
        jitterBufferTarget?: number;
      };
      try {
        if ('playoutDelayHint' in r) r.playoutDelayHint = sec;
        if ('jitterBufferTarget' in r) r.jitterBufferTarget = ms;
      } catch {
        // Ignore unsupported browser property
      }
    }
  }, []);

  const stopNativeSystemCapture = useCallback(() => {
    if (nativePcmCleanupRef.current) {
      nativePcmCleanupRef.current();
      nativePcmCleanupRef.current = null;
    }
    const bridge = resolvedRole === 'phone' ? getAndroidNativeBridge() : null;
    try {
      bridge?.stopSystemAudioCapture?.();
    } catch {
      // Ignore
    }
    if (nativeAudioCtxRef.current) {
      try {
        void nativeAudioCtxRef.current.close();
      } catch {
        // Ignore
      }
      nativeAudioCtxRef.current = null;
    }
    nativeNextTimeRef.current = 0;
  }, [resolvedRole]);

  const stopRelayLocal = useCallback(
    (notifyPeer = false) => {
      stopNativeSystemCapture();
      try {
        pcRef.current?.close();
      } catch {
        // Ignore
      }
      pcRef.current = null;
      pendingIceRef.current = [];
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      if (remoteAudioRef.current) {
        remoteAudioRef.current.srcObject = null;
      }
      setRelayOn(false);
      setRelayStatus('Off');
      setRelayHint(null);
      if (notifyPeer) {
        sessionRef.current.sendWebRtcSignal({
          channel: 'audio_relay',
          signalType: 'stop',
          senderRole: mySenderRole,
        });
      }
    },
    [mySenderRole, stopNativeSystemCapture]
  );

  // Unlock HTMLAudioElement playback synchronously on user tap so remote stream plays immediately
  const unlockRemoteAudioElement = useCallback(() => {
    const el = remoteAudioRef.current;
    if (!el) return;
    try {
      el.muted = false;
      el.volume = 1;
      const playAttempt = el.play();
      if (playAttempt && typeof playAttempt.catch === 'function') {
        playAttempt.catch(() => {});
      }
    } catch {
      // Ignore autoplay unlock rejection before srcObject is attached
    }
  }, []);

  const attachAndSendOffer = useCallback(
    async (stream: MediaStream, rawStudio: boolean) => {
      streamRef.current = stream;
      const pc = new RTCPeerConnection({ iceServers: [] });
      pcRef.current = pc;
      pendingIceRef.current = [];

      for (const track of stream.getAudioTracks()) {
        pc.addTrack(track, stream);
      }

      pc.onicecandidate = (e) => {
        if (e.candidate) {
          sessionRef.current.sendWebRtcSignal({
            channel: 'audio_relay',
            signalType: 'ice',
            candidate: e.candidate.toJSON(),
            senderRole: mySenderRole,
          });
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') {
          setRelayStatus('Live');
        } else if (pc.connectionState === 'failed') {
          setRelayStatus('Error');
        }
      };

      const offer = await pc.createOffer();
      const tuned: RTCSessionDescriptionInit = {
        type: offer.type,
        sdp: offer.sdp ? tuneOpusSdp(offer.sdp, rawStudio) : offer.sdp,
      };
      await pc.setLocalDescription(tuned);
      sessionRef.current.sendWebRtcSignal({
        channel: 'audio_relay',
        signalType: 'offer',
        sdp: tuned,
        senderRole: mySenderRole,
      });
    },
    [mySenderRole]
  );

  const startAndroidNativeSystemCapture = useCallback(
    async (rawStudio: boolean): Promise<boolean> => {
      const bridge = getAndroidNativeBridge();
      if (!bridge?.supportsSystemAudioCapture?.() || !bridge.startSystemAudioCapture) {
        return false;
      }

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx({ sampleRate: 48000, latencyHint: 'interactive' });
      nativeAudioCtxRef.current = ctx;
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }
      const dest = ctx.createMediaStreamDestination();
      nativeNextTimeRef.current = ctx.currentTime + 0.03;

      return new Promise<boolean>((resolve) => {
        let settled = false;

        const onPcm = (ev: Event) => {
          const b64 = (ev as CustomEvent<string>).detail;
          const activeCtx = nativeAudioCtxRef.current;
          if (!b64 || !activeCtx || activeCtx.state === 'closed') return;
          try {
            const bytes = decodeBase64ToBytes(b64);
            const samplePairs = Math.floor(bytes.byteLength / 4); // 16-bit stereo LE
            if (samplePairs <= 0) return;
            const view = new DataView(bytes.buffer, bytes.byteOffset, samplePairs * 4);
            const buffer = activeCtx.createBuffer(2, samplePairs, 48000);
            const left = buffer.getChannelData(0);
            const right = buffer.getChannelData(1);
            for (let i = 0; i < samplePairs; i++) {
              left[i] = view.getInt16(i * 4, true) / 32768;
              right[i] = view.getInt16(i * 4 + 2, true) / 32768;
            }
            const src = activeCtx.createBufferSource();
            src.buffer = buffer;
            src.connect(dest);

            const now = activeCtx.currentTime;
            const targetLead = Math.max(0.018, relayLatencyRef.current / 1000);
            if (nativeNextTimeRef.current < now + 0.005 || nativeNextTimeRef.current > now + targetLead + 0.14) {
              nativeNextTimeRef.current = now + targetLead;
            }
            src.start(nativeNextTimeRef.current);
            nativeNextTimeRef.current += buffer.duration;
          } catch {
            // Ignore malformed chunk
          }
        };

        const onState = (ev: Event) => {
          const detail = (ev as CustomEvent<{ active?: boolean; error?: string }>).detail;
          if (detail?.active) {
            if (!settled) {
              settled = true;
              setRelayHint('Streaming Phone System Audio');
              void attachAndSendOffer(dest.stream, rawStudio)
                .then(() => resolve(true))
                .catch(() => {
                  stopRelayLocal(false);
                  resolve(false);
                });
            }
          } else {
            if (!settled) {
              settled = true;
              if (detail?.error) setRelayHint(detail.error);
              stopNativeSystemCapture();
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

        setRelayHint('Approve audio capture prompt on phone');
        bridge.startSystemAudioCapture?.();
      });
    },
    [attachAndSendOffer, stopNativeSystemCapture, stopRelayLocal]
  );

  const startRelaySender = useCallback(
    async (rawStudio: boolean, captureMode: RelayCaptureMode) => {
      stopRelayLocal(false);
      setRelayOn(true);
      setRelayStatus('Connecting');
      setRelayHint(null);

      try {
        // 1. Phone System Audio via Android 10+ native AudioPlaybackCapture (never silently fall back to Mic!)
        if (resolvedRole === 'phone' && captureMode === 'system') {
          const bridge = getAndroidNativeBridge();
          if (bridge?.supportsSystemAudioCapture?.() && bridge.startSystemAudioCapture) {
            const started = await startAndroidNativeSystemCapture(rawStudio);
            if (started) return;
            setRelayStatus('Error');
            setRelayOn(false);
            setRelayHint((prev) =>
              prev && prev !== 'Approve audio capture prompt on phone'
                ? prev
                : 'Approve Phone System Audio capture prompt to stream Phone output'
            );
            return;
          }
          setRelayStatus('Error');
          setRelayOn(false);
          setRelayHint(
            bridge
              ? 'Reinstall the latest AD Rusty APK so native System Audio capture is included'
              : 'Phone System Audio requires the AD Rusty Android app (Android 10+)'
          );
          return;
        }

        let stream: MediaStream | null = null;

        // 2. Desktop / browser system audio via getDisplayMedia
        if (captureMode === 'system' && navigator.mediaDevices?.getDisplayMedia) {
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
              stream = new MediaStream(disp.getAudioTracks());
              setRelayHint(
                resolvedRole === 'pc' ? 'Streaming PC System Audio' : 'Streaming Device Audio'
              );
            }
          } catch {
            stream = null;
          }
        }

        // 3. Direct Microphone capture (explicit Mic mode or clean fallback)
        if (!stream && navigator.mediaDevices?.getUserMedia) {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: !rawStudio,
              noiseSuppression: !rawStudio,
              autoGainControl: !rawStudio,
              channelCount: 2,
              sampleRate: 48000,
            },
          });
          if (captureMode === 'mic') {
            setRelayHint(resolvedRole === 'phone' ? 'Streaming Phone Mic' : 'Streaming PC Mic');
          }
        }

        if (!stream) {
          setRelayStatus('Error');
          setRelayHint('Audio capture permission required');
          setRelayOn(false);
          return;
        }

        await attachAndSendOffer(stream, rawStudio);
      } catch {
        setRelayStatus('Error');
        setRelayHint('Allow microphone or audio capture permission');
        setRelayOn(false);
      }
    },
    [attachAndSendOffer, resolvedRole, startAndroidNativeSystemCapture, stopRelayLocal]
  );

  // Persistent app-wide WebRTC signaling listener (active on EVERY tab so Relay stays connected!)
  useEffect(() => {
    return subscribeWebRtc(async (sig) => {
      if (sig.channel !== 'audio_relay') return;
      if (sig.senderRole === mySenderRole) return;

      if (sig.signalType === 'stop') {
        stopRelayLocal(false);
        return;
      }

      if (sig.signalType === 'request') {
        let raw = relayRawRef.current;
        let captureMode: RelayCaptureMode = relayCaptureModeRef.current;
        if (sig.mediaTitle) {
          try {
            const parsed = JSON.parse(sig.mediaTitle) as {
              rawStudio?: boolean;
              latencyMs?: number;
              captureMode?: RelayCaptureMode;
            };
            if (typeof parsed.rawStudio === 'boolean') {
              raw = parsed.rawStudio;
              setRelayRawStudio(raw);
            }
            if (typeof parsed.latencyMs === 'number') {
              setRelayLatencyMsState(parsed.latencyMs);
            }
            if (parsed.captureMode === 'system' || parsed.captureMode === 'mic') {
              captureMode = parsed.captureMode;
              setRelayCaptureModeState(captureMode);
            }
          } catch {
            // Ignore
          }
        }
        setRelaySourceState(resolvedRole);
        void startRelaySender(raw, captureMode);
        return;
      }

      if (sig.signalType === 'offer' && sig.sdp) {
        stopRelayLocal(false);
        setRelayOn(true);
        setRelaySourceState(sig.senderRole === 'mobile' ? 'phone' : 'pc');
        setRelayStatus('Connecting');
        setRelayHint(
          sig.senderRole === 'mobile' ? 'Receiving Phone Audio' : 'Receiving PC Audio'
        );

        const pc = new RTCPeerConnection({ iceServers: [] });
        pcRef.current = pc;
        pendingIceRef.current = [];

        pc.ontrack = (ev) => {
          const remoteStream = ev.streams[0] || new MediaStream([ev.track]);
          if (remoteAudioRef.current) {
            remoteAudioRef.current.srcObject = remoteStream;
            remoteAudioRef.current.muted = false;
            remoteAudioRef.current.volume = 1;
            void remoteAudioRef.current.play().catch(() => {
              setRelayHint('Tap Audio to unmute playback');
            });
          }
          applyReceiverLatency(pc, relayLatencyRef.current);
          setRelayStatus('Live');
        };

        pc.onconnectionstatechange = () => {
          if (pc.connectionState === 'connected') setRelayStatus('Live');
          else if (pc.connectionState === 'failed') {
            setRelayStatus('Error');
          }
        };

        pc.onicecandidate = (e) => {
          if (e.candidate) {
            sessionRef.current.sendWebRtcSignal({
              channel: 'audio_relay',
              signalType: 'ice',
              candidate: e.candidate.toJSON(),
              senderRole: mySenderRole,
            });
          }
        };

        try {
          await pc.setRemoteDescription(new RTCSessionDescription(sig.sdp));
          for (const queued of pendingIceRef.current) {
            try {
              await pc.addIceCandidate(new RTCIceCandidate(queued));
            } catch {
              // Ignore
            }
          }
          pendingIceRef.current = [];
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          sessionRef.current.sendWebRtcSignal({
            channel: 'audio_relay',
            signalType: 'answer',
            sdp: answer,
            senderRole: mySenderRole,
          });
        } catch {
          setRelayStatus('Error');
        }
        return;
      }

      if (sig.signalType === 'answer' && sig.sdp && pcRef.current) {
        try {
          await pcRef.current.setRemoteDescription(new RTCSessionDescription(sig.sdp));
          for (const queued of pendingIceRef.current) {
            try {
              await pcRef.current.addIceCandidate(new RTCIceCandidate(queued));
            } catch {
              // Ignore
            }
          }
          pendingIceRef.current = [];
          setRelayStatus('Live');
        } catch {
          setRelayStatus('Error');
        }
        return;
      }

      if (sig.signalType === 'ice' && sig.candidate) {
        const pc = pcRef.current;
        if (pc && pc.remoteDescription) {
          try {
            await pc.addIceCandidate(new RTCIceCandidate(sig.candidate));
          } catch {
            // Ignore stale ICE
          }
        } else {
          pendingIceRef.current.push(sig.candidate);
        }
      }
    });
  }, [applyReceiverLatency, mySenderRole, resolvedRole, startRelaySender, stopRelayLocal, subscribeWebRtc]);

  const stopRelayLocalRef = useRef(stopRelayLocal);
  stopRelayLocalRef.current = stopRelayLocal;

  // Only tear down the relay on true provider unmount (never on state updates!)
  useEffect(() => {
    return () => {
      stopRelayLocalRef.current(false);
    };
  }, []);

  const setRelayLatencyMs = useCallback(
    (ms: number) => {
      const clamped = Math.max(10, Math.min(160, Math.round(ms)));
      relayLatencyRef.current = clamped;
      setRelayLatencyMsState(clamped);
      if (pcRef.current) {
        applyReceiverLatency(pcRef.current, clamped);
      }
    },
    [applyReceiverLatency]
  );

  const setRelaySource = useCallback(
    (next: RelaySourceRole) => {
      if (relayOn) return;
      setRelaySourceState(next);
    },
    [relayOn]
  );

  const setRelayCaptureMode = useCallback(
    (next: RelayCaptureMode) => {
      setRelayCaptureModeState(next);
      relayCaptureModeRef.current = next;
      // If actively streaming from this device, restart immediately with new source
      if (relayOn && relaySource === resolvedRole) {
        void startRelaySender(relayRawRef.current, next);
      } else if (relayOn) {
        sessionRef.current.sendWebRtcSignal({
          channel: 'audio_relay',
          signalType: 'request',
          senderRole: mySenderRole,
          mediaTitle: JSON.stringify({
            latencyMs: relayLatencyRef.current,
            rawStudio: relayRawRef.current,
            captureMode: next,
          }),
        });
      }
    },
    [mySenderRole, relayOn, relaySource, resolvedRole, startRelaySender]
  );

  const toggleRelay = useCallback(() => {
    if (relayOn) {
      stopRelayLocal(true);
      return;
    }
    unlockRemoteAudioElement();
    if (relaySource === resolvedRole) {
      void startRelaySender(relayRawRef.current, relayCaptureModeRef.current);
    } else {
      setRelayOn(true);
      setRelayStatus('Connecting');
      setRelayHint(
        relaySource === 'phone' ? 'Requesting audio from Phone…' : 'Requesting audio from PC…'
      );
      sessionRef.current.sendWebRtcSignal({
        channel: 'audio_relay',
        signalType: 'request',
        senderRole: mySenderRole,
        mediaTitle: JSON.stringify({
          latencyMs: relayLatencyRef.current,
          rawStudio: relayRawRef.current,
          captureMode: relayCaptureModeRef.current,
        }),
      });
    }
  }, [
    mySenderRole,
    relayOn,
    relaySource,
    resolvedRole,
    startRelaySender,
    stopRelayLocal,
    unlockRemoteAudioElement,
  ]);

  const stopRelay = useCallback(() => {
    stopRelayLocal(true);
  }, [stopRelayLocal]);

  return (
    <AudioRelayContext.Provider
      value={{
        resolvedRole,
        relayOn,
        relaySource,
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
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />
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
