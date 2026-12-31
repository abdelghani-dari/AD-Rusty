import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { RustySessionApi } from './useRustySession';
import type { PeerRole } from '../types/rusty';
import { getAndroidNativeBridge } from '../lib/nativePermissions';
import { notifyOutsideAppAccessRequest } from '../lib/accessNotifications';

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

export type MirrorRotationAngle = 0 | 90 | 180 | 270;

export interface IncomingMirrorShareRequest {
  senderRole: PeerRole;
  startedAt: number;
}

interface MirrorStreamContextValue {
  streaming: boolean;
  receiving: boolean;
  active: boolean;
  shareAccepted: boolean;
  incomingShareRequest: IncomingMirrorShareRequest | null;
  incomingScreenRequest: IncomingMirrorShareRequest | null;
  outgoingShareRequestPending: boolean;
  muted: boolean;
  volume: number;
  shareAudioOnCast: boolean;
  setShareAudioOnCast: (next: boolean) => void;
  rotation: MirrorRotationAngle;
  fillMode: 'contain' | 'cover';
  interactiveControl: boolean;
  tapDot: { x: number; y: number } | null;
  hasStream: boolean;
  remoteFrameUrl: string;
  mjpegStreamUrl: string;
  mirrorQuality: 'smooth' | 'balanced' | 'crisp';
  setMirrorQuality: (preset: 'smooth' | 'balanced' | 'crisp') => void;
  setMuted: React.Dispatch<React.SetStateAction<boolean>>;
  setVolume: (vol: number) => void;
  setRotation: React.Dispatch<React.SetStateAction<MirrorRotationAngle>>;
  rotateScreen: (lockFullscreenOrientation?: boolean) => void;
  setFillMode: React.Dispatch<React.SetStateAction<'contain' | 'cover'>>;
  setInteractiveControl: React.Dispatch<React.SetStateAction<boolean>>;
  attachVideo: (el: HTMLVideoElement | null) => void;
  startScreenShare: () => Promise<void>;
  stopMirror: () => void;
  acceptIncomingShare: () => void;
  declineIncomingShare: () => void;
  requestPeerScreenShare: () => void;
  acceptPeerScreenRequest: () => Promise<void>;
  declinePeerScreenRequest: () => void;
  sendAbsoluteClick: (xRatio: number, yRatio: number, button?: 'left' | 'right' | 'double') => void;
  sendAbsoluteMove: (xRatio: number, yRatio: number) => void;
  sendSwipe: (x1: number, y1: number, x2: number, y2: number, durationMs?: number) => void;
  sendScroll: (scrollY: number, xRatio?: number, yRatio?: number) => void;
  sendNav: (navAction: 'back' | 'home' | 'recents') => void;
}

const MirrorStreamContext = createContext<MirrorStreamContextValue | null>(null);

interface MirrorStreamProviderProps {
  session: RustySessionApi;
  selfRole: PeerRole;
  children: React.ReactNode;
}

/**
 * Persistent Workspace-Level Screen Mirror Provider:
 * - Stabilizes session via ref so ~900ms session state polls NEVER tear down WebRTC/cast listeners.
 * - Supports both WebRTC display streams and Android native MediaProjection JPEG frame casting.
 * - On PC, surfaces an explicit Accept / Decline prompt when Phone begins sharing its screen.
 */
export const MirrorStreamProvider: React.FC<MirrorStreamProviderProps> = ({
  session,
  selfRole,
  children,
}) => {
  const [streaming, setStreaming] = useState(false);
  const [receiving, setReceiving] = useState(false);
  const [shareAccepted, setShareAccepted] = useState(true);
  const [incomingShareRequest, setIncomingShareRequest] =
    useState<IncomingMirrorShareRequest | null>(null);
  const [incomingScreenRequest, setIncomingScreenRequest] =
    useState<IncomingMirrorShareRequest | null>(null);
  const [outgoingShareRequestPending, setOutgoingShareRequestPending] = useState(false);
  const [remoteFrameUrl, setRemoteFrameUrl] = useState<string>('');
  const [mjpegEpoch, setMjpegEpoch] = useState<number>(0);
const SHARE_AUDIO_ON_CAST_KEY = 'ad_rusty_mirror_share_audio_v1';

  const [muted, setMuted] = useState(true);
  const [volume, setVolumeState] = useState(1);
  const [shareAudioOnCast, setShareAudioOnCastState] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(SHARE_AUDIO_ON_CAST_KEY);
      return saved === null ? true : saved !== 'false';
    } catch {
      return true;
    }
  });
  const [rotation, setRotation] = useState<MirrorRotationAngle>(0);
  const [fillMode, setFillMode] = useState<'contain' | 'cover'>('contain');
  const [interactiveControl, setInteractiveControl] = useState(true);
  const [mirrorQuality, setMirrorQualityState] = useState<'smooth' | 'balanced' | 'crisp'>('smooth');
  const tapDot: { x: number; y: number } | null = null;

  const sessionRef = useRef(session);
  sessionRef.current = session;
  const subscribeWebRtc = session.subscribeWebRtc;
  const subscribeMirrorControl = session.subscribeMirrorControl;

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const mountedVideosRef = useRef<Set<HTMLVideoElement>>(new Set());
  const volumeRef = useRef(1);
  const mutedRef = useRef(true);
  const shareAudioOnCastRef = useRef(shareAudioOnCast);
  const mirrorAutoAudioRef = useRef(false);
  const streamingRef = useRef(false);
  const receivingRef = useRef(false);
  const shareAcceptedRef = useRef(true);
  const lastFrameAtRef = useRef(0);

  volumeRef.current = volume;
  mutedRef.current = muted;
  shareAudioOnCastRef.current = shareAudioOnCast;
  streamingRef.current = streaming;
  receivingRef.current = receiving;
  shareAcceptedRef.current = shareAccepted;

  const setShareAudioOnCast = useCallback((next: boolean) => {
    setShareAudioOnCastState(next);
    shareAudioOnCastRef.current = next;
    try {
      localStorage.setItem(SHARE_AUDIO_ON_CAST_KEY, String(next));
    } catch {
      // Ignore
    }
  }, []);

  const syncStreamToAllVideos = useCallback((stream: MediaStream | null) => {
    mountedVideosRef.current.forEach((v) => {
      try {
        if (v.srcObject !== stream) {
          v.srcObject = stream;
        }
        v.muted = mutedRef.current || streamingRef.current;
        v.volume = Math.max(0, Math.min(1, volumeRef.current));
        if (stream) {
          void v.play().catch(() => {});
        }
      } catch {
        // Ignore media element errors
      }
    });
  }, []);

  const setVolume = useCallback((vol: number) => {
    const clamped = Math.max(0, Math.min(1, vol));
    volumeRef.current = clamped;
    setVolumeState(clamped);
    if (clamped > 0 && mutedRef.current) {
      setMuted(false);
    }
    mountedVideosRef.current.forEach((v) => {
      try {
        v.volume = clamped;
        v.muted = clamped === 0 || streamingRef.current;
      } catch {
        // Ignore
      }
    });
  }, []);

  useEffect(() => {
    mountedVideosRef.current.forEach((v) => {
      try {
        v.muted = muted || streaming;
        v.volume = Math.max(0, Math.min(1, volume));
      } catch {
        // Ignore
      }
    });
    if (selfRole === 'pc' && receiving && mjpegEpoch > 0) {
      const origin = sessionRef.current.serverOrigin || '';
      void fetch(`${origin}/api/audio-bridge/muted`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ muted }),
      }).catch(() => {});
      void fetch(`${origin}/api/audio-bridge/volume`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ volume }),
      }).catch(() => {});
    }
  }, [mjpegEpoch, muted, receiving, selfRole, streaming, volume]);

  const attachVideo = useCallback((el: HTMLVideoElement | null) => {
    if (!el) return;
    mountedVideosRef.current.add(el);
    if (streamRef.current && el.srcObject !== streamRef.current) {
      el.srcObject = streamRef.current;
      el.muted = mutedRef.current || streamingRef.current;
      el.volume = volumeRef.current;
      void el.play().catch(() => {});
    }
  }, []);

  // Prune detached video elements periodically so ref set never leaks
  useEffect(() => {
    const timer = window.setInterval(() => {
      mountedVideosRef.current.forEach((v) => {
        if (!v.isConnected) {
          mountedVideosRef.current.delete(v);
        }
      });
    }, 4000);
    return () => window.clearInterval(timer);
  }, []);

  const cleanup = useCallback(() => {
    pcRef.current?.close();
    pcRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    syncStreamToAllVideos(null);
    setRemoteFrameUrl('');
    setMjpegEpoch(0);
    setStreaming(false);
    setReceiving(false);
    setIncomingShareRequest(null);
    setIncomingScreenRequest(null);
    setOutgoingShareRequestPending(false);
    setShareAccepted(true);
    shareAcceptedRef.current = true;
    receivingRef.current = false;
    lastFrameAtRef.current = 0;
  }, [syncStreamToAllVideos]);

  // Clean up only if the entire workspace unmounts or user disconnects
  useEffect(() => cleanup, [cleanup]);

  useEffect(() => {
    if (session.phase === 'disconnected') {
      cleanup();
    }
  }, [session.phase, cleanup]);

  const acceptIncomingShare = useCallback(() => {
    shareAcceptedRef.current = true;
    setShareAccepted(true);
    setIncomingShareRequest(null);
  }, []);

  const declineIncomingShare = useCallback(() => {
    sessionRef.current.sendWebRtcSignal({
      channel: 'mirror',
      signalType: 'stop',
      senderRole: selfRole,
    });
    cleanup();
  }, [cleanup, selfRole]);

  // Handle remote nav feedback on receiving side (click circle overlay intentionally disabled)
  useEffect(() => {
    return subscribeMirrorControl((ev) => {
      if (ev.kind === 'nav' && ev.navAction) {
        sessionRef.current.pushToast(`Key · ${ev.navAction.toUpperCase()}`, undefined, 'neutral');
      }
    });
  }, [subscribeMirrorControl]);

  // Persistent WebRTC & Native Frame Mirror signaling listener (stable across polls & tabs!)
  useEffect(() => {
    return subscribeWebRtc(async (signal) => {
      if (signal.channel !== 'mirror') return;
      try {
        if (signal.signalType === 'stop') {
          if (selfRole === 'mobile') {
            getAndroidNativeBridge()?.stopScreenCast?.();
          }
          cleanup();
          return;
        }

        if (signal.signalType === 'cast-start' && signal.senderRole !== selfRole) {
          setReceiving(true);
          receivingRef.current = true;
          setMjpegEpoch(Date.now());
          setOutgoingShareRequestPending(false);
          shareAcceptedRef.current = true;
          setShareAccepted(true);
          setIncomingShareRequest(null);
          return;
        }

        if (signal.signalType === 'frame' && typeof signal.frame === 'string') {
          if (signal.senderRole === selfRole) return;
          lastFrameAtRef.current = Date.now();
          setReceiving(true);
          receivingRef.current = true;
          setOutgoingShareRequestPending(false);
          setRemoteFrameUrl(signal.frame);
          shareAcceptedRef.current = true;
          setShareAccepted(true);
          setIncomingShareRequest(null);
          return;
        }

        if (signal.signalType === 'request-screen' && signal.senderRole !== selfRole) {
          setIncomingScreenRequest({
            senderRole: signal.senderRole,
            startedAt: Date.now(),
          });
          const requesterLabel = signal.senderRole === 'mobile' ? 'Phone' : 'PC';
          if (selfRole === 'pc' || selfRole === 'mobile') {
            notifyOutsideAppAccessRequest({
              selfRole,
              kind: 'mirror-request',
              title: `${requesterLabel} requested your screen`,
              subtitle:
                selfRole === 'pc'
                  ? 'Accept to share your PC screen live or decline'
                  : 'Tap to open AD Rusty and accept',
              forceMobile: selfRole === 'mobile',
            });
          }
          return;
        }

        if (signal.signalType === 'request-declined' && signal.senderRole !== selfRole) {
          setOutgoingShareRequestPending(false);
          sessionRef.current.pushToast(
            `${signal.senderRole === 'pc' ? 'PC' : 'Phone'} declined screen share`,
            undefined,
            'neutral'
          );
          return;
        }

        if (signal.signalType === 'offer' && signal.sdp) {
          cleanup();
          const pc = new RTCPeerConnection(RTC_CONFIG);
          pcRef.current = pc;
          pc.onicecandidate = (e) => {
            if (e.candidate) {
              sessionRef.current.sendWebRtcSignal({
                channel: 'mirror',
                signalType: 'ice',
                candidate: e.candidate.toJSON(),
                senderRole: selfRole,
              });
            }
          };
          pc.ontrack = (e) => {
            const [remote] = e.streams;
            if (remote) {
              streamRef.current = remote;
              setReceiving(true);
              receivingRef.current = true;
              setOutgoingShareRequestPending(false);
              shareAcceptedRef.current = true;
              setShareAccepted(true);
              setIncomingShareRequest(null);
              syncStreamToAllVideos(remote);
            }
          };
          await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          sessionRef.current.sendWebRtcSignal({
            channel: 'mirror',
            signalType: 'answer',
            sdp: answer,
            senderRole: selfRole,
          });
        } else if (signal.signalType === 'answer' && signal.sdp && pcRef.current) {
          await pcRef.current.setRemoteDescription(new RTCSessionDescription(signal.sdp));
        } else if (signal.signalType === 'ice' && signal.candidate && pcRef.current) {
          await pcRef.current.addIceCandidate(new RTCIceCandidate(signal.candidate));
        } else if (signal.signalType === 'quality' && signal.qualityPreset) {
          setMirrorQualityState(signal.qualityPreset);
          if (selfRole === 'mobile') {
            getAndroidNativeBridge()?.setMirrorQuality?.(signal.qualityPreset);
          }
        }
      } catch {
        // Ignore transient ICE errors
      }
    });
  }, [subscribeWebRtc, selfRole, cleanup, syncStreamToAllVideos]);

  // Native Android MediaProjection frame & state events (stable — never churns on session poll!)
  useEffect(() => {
    if (selfRole !== 'mobile') return;
    const onFrame = (ev: Event) => {
      const dataUrl = (ev as CustomEvent<string>).detail;
      if (!dataUrl) return;
      setRemoteFrameUrl(dataUrl);
      sessionRef.current.sendWebRtcSignal({
        channel: 'mirror',
        signalType: 'frame',
        frame: dataUrl,
        senderRole: 'mobile',
      });
    };
    const onCastState = (ev: Event) => {
      const detail = (ev as CustomEvent<{ active?: boolean; error?: string }>).detail;
      const isNowActive = Boolean(detail?.active);
      setStreaming(isNowActive);
      streamingRef.current = isNowActive;
      if (isNowActive) {
        sessionRef.current.sendWebRtcSignal({
          channel: 'mirror',
          signalType: 'cast-start',
          senderRole: 'mobile',
        });
        sessionRef.current.pushToast('Sharing screen to PC', 'Waiting for PC to view', 'accent');
        // Auto-link simultaneous Phone System Audio (muted on PC by default) using the same MediaProjection
        const bridge = getAndroidNativeBridge();
        if (shareAudioOnCastRef.current && bridge?.startUdpAudioBridge) {
          const origin = sessionRef.current.serverOrigin || '';
          void (async () => {
            try {
              const startRes = await fetch(`${origin}/api/audio-bridge/start`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: '{}',
              });
              const startJson = (await startRes.json()) as {
                ok?: boolean;
                data?: { json?: string };
              };
              if (startJson.ok && startJson.data?.json) {
                await fetch(`${origin}/api/audio-bridge/muted`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ muted: mutedRef.current }),
                }).catch(() => {});
                mirrorAutoAudioRef.current = true;
                bridge.startUdpAudioBridge?.(startJson.data.json, false);
              }
            } catch {
              // Non-fatal if audio bridge start unavailable
            }
          })();
        }
      } else {
        setRemoteFrameUrl('');
        if (mirrorAutoAudioRef.current) {
          mirrorAutoAudioRef.current = false;
          getAndroidNativeBridge()?.stopUdpAudioBridge?.();
          const origin = sessionRef.current.serverOrigin || '';
          void fetch(`${origin}/api/audio-bridge/stop`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: '{}',
          }).catch(() => {});
        }
        sessionRef.current.sendWebRtcSignal({
          channel: 'mirror',
          signalType: 'stop',
          senderRole: 'mobile',
        });
        if (detail?.error) {
          sessionRef.current.pushToast('Screen share stopped', detail.error, 'warning');
        }
      }
    };
    window.addEventListener('ad-rusty-screen-frame', onFrame);
    window.addEventListener('ad-rusty-screen-cast-state', onCastState);
    return () => {
      window.removeEventListener('ad-rusty-screen-frame', onFrame);
      window.removeEventListener('ad-rusty-screen-cast-state', onCastState);
    };
  }, [selfRole]);

  const startScreenShare = useCallback(async () => {
    cleanup();
    const androidBridge = selfRole === 'mobile' ? getAndroidNativeBridge() : null;
    if (androidBridge?.startScreenCast) {
      androidBridge.startScreenCast();
      return;
    }
    if (!navigator.mediaDevices?.getDisplayMedia) {
      if (selfRole === 'mobile') {
        sessionRef.current.sendWebRtcSignal({
          channel: 'mirror',
          signalType: 'request-phone-mirror',
          senderRole: 'mobile',
          appName: 'Phone Screen (scrcpy)',
        });
        sessionRef.current.pushToast(
          'Launching Phone Mirror on PC',
          'Starting scrcpy on your connected PC',
          'accent'
        );
      } else {
        sessionRef.current.pushToast(
          'Screen share unavailable',
          'Use Native scrcpy or a browser with display capture',
          'warning'
        );
      }
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 60 } },
        audio: true,
      });
      streamRef.current = stream;
      setStreaming(true);
      streamingRef.current = true;
      syncStreamToAllVideos(stream);

      const pc = new RTCPeerConnection(RTC_CONFIG);
      pcRef.current = pc;
      stream.getTracks().forEach((t) => pc.addTrack(t, stream));
      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        sessionRef.current.sendWebRtcSignal({
          channel: 'mirror',
          signalType: 'stop',
          senderRole: selfRole,
        });
        cleanup();
      });
      pc.onicecandidate = (e) => {
        if (e.candidate) {
          sessionRef.current.sendWebRtcSignal({
            channel: 'mirror',
            signalType: 'ice',
            candidate: e.candidate.toJSON(),
            senderRole: selfRole,
          });
        }
      };
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      sessionRef.current.sendWebRtcSignal({
        channel: 'mirror',
        signalType: 'offer',
        sdp: offer,
        senderRole: selfRole,
      });
    } catch {
      sessionRef.current.pushToast('Screen share cancelled', undefined, 'neutral');
    }
  }, [cleanup, selfRole, syncStreamToAllVideos]);

  const stopMirror = useCallback(() => {
    if (selfRole === 'mobile') {
      getAndroidNativeBridge()?.stopScreenCast?.();
      if (mirrorAutoAudioRef.current) {
        mirrorAutoAudioRef.current = false;
        getAndroidNativeBridge()?.stopUdpAudioBridge?.();
      }
    }
    sessionRef.current.sendWebRtcSignal({
      channel: 'mirror',
      signalType: 'stop',
      senderRole: selfRole,
    });
    cleanup();
  }, [cleanup, selfRole]);

  const rotateScreen = useCallback((lockFullscreenOrientation = false) => {
    setRotation((prev) => {
      const next = (prev === 0 ? 90 : 0) as MirrorRotationAngle;
      try {
        const orient = screen.orientation as unknown as {
          lock?: (mode: string) => Promise<void>;
        };
        if (lockFullscreenOrientation && orient?.lock) {
          void orient
            .lock(next === 90 ? 'landscape' : 'portrait')
            .catch(() => {});
        }
      } catch {
        // CSS rotation handles every platform cleanly
      }
      return next;
    });
  }, []);

  const setMirrorQuality = useCallback(
    (preset: 'smooth' | 'balanced' | 'crisp') => {
      setMirrorQualityState(preset);
      if (selfRole === 'mobile') {
        getAndroidNativeBridge()?.setMirrorQuality?.(preset);
      } else {
        sessionRef.current.sendWebRtcSignal({
          channel: 'mirror',
          signalType: 'quality',
          qualityPreset: preset,
          senderRole: selfRole,
        });
      }
    },
    [selfRole]
  );

  const sendAbsoluteClick = useCallback(
    (xRatio: number, yRatio: number, button: 'left' | 'right' | 'double' = 'left') => {
      const clampedX = Math.max(0, Math.min(1, xRatio));
      const clampedY = Math.max(0, Math.min(1, yRatio));
      sessionRef.current.sendMirrorControl({
        kind: 'click',
        xRatio: Number(clampedX.toFixed(4)),
        yRatio: Number(clampedY.toFixed(4)),
        button,
        timestamp: Date.now(),
      });
    },
    []
  );

  const sendAbsoluteMove = useCallback((xRatio: number, yRatio: number) => {
    const clampedX = Math.max(0, Math.min(1, xRatio));
    const clampedY = Math.max(0, Math.min(1, yRatio));
    sessionRef.current.sendMirrorControl({
      kind: 'move',
      xRatio: Number(clampedX.toFixed(4)),
      yRatio: Number(clampedY.toFixed(4)),
      timestamp: Date.now(),
    });
  }, []);

  const sendSwipe = useCallback(
    (x1: number, y1: number, x2: number, y2: number, durationMs = 180) => {
      const cx1 = Math.max(0, Math.min(1, x1));
      const cy1 = Math.max(0, Math.min(1, y1));
      const cx2 = Math.max(0, Math.min(1, x2));
      const cy2 = Math.max(0, Math.min(1, y2));
      sessionRef.current.sendMirrorControl({
        kind: 'swipe',
        xRatio: Number(cx1.toFixed(4)),
        yRatio: Number(cy1.toFixed(4)),
        endXRatio: Number(cx2.toFixed(4)),
        endYRatio: Number(cy2.toFixed(4)),
        durationMs: Math.round(Math.max(45, Math.min(800, durationMs))),
        timestamp: Date.now(),
      });
    },
    []
  );

  const sendScroll = useCallback((scrollY: number, xRatio = 0.5, yRatio = 0.5) => {
    const cx = Math.max(0, Math.min(1, xRatio));
    const cy = Math.max(0, Math.min(1, yRatio));
    sessionRef.current.sendMirrorControl({
      kind: 'scroll',
      xRatio: Number(cx.toFixed(4)),
      yRatio: Number(cy.toFixed(4)),
      scrollY,
      timestamp: Date.now(),
    });
  }, []);

  const sendNav = useCallback((navAction: 'back' | 'home' | 'recents') => {
    sessionRef.current.sendMirrorControl({ kind: 'nav', navAction, timestamp: Date.now() });
  }, []);

  const mjpegStreamUrl =
    selfRole === 'pc' &&
    receiving &&
    shareAccepted &&
    !streamRef.current &&
    session.roomId &&
    mjpegEpoch > 0
      ? `${session.serverOrigin || ''}/api/mirror/stream?roomId=${encodeURIComponent(
          session.roomId
        )}&token=${encodeURIComponent(session.token || '')}&t=${mjpegEpoch}`
      : '';

  const active =
    streaming || ((receiving || Boolean(remoteFrameUrl) || Boolean(mjpegStreamUrl)) && shareAccepted);

  const requestPeerScreenShare = useCallback(() => {
    setOutgoingShareRequestPending(true);
    sessionRef.current.sendWebRtcSignal({
      channel: 'mirror',
      signalType: 'request-screen',
      senderRole: selfRole,
    });
    sessionRef.current.pushToast(
      `Requested ${selfRole === 'pc' ? 'Phone' : 'PC'} Screen`,
      'Waiting for acceptance…',
      'neutral'
    );
  }, [selfRole]);

  const acceptPeerScreenRequest = useCallback(async () => {
    setIncomingScreenRequest(null);
    await startScreenShare();
  }, [startScreenShare]);

  const declinePeerScreenRequest = useCallback(() => {
    setIncomingScreenRequest(null);
    sessionRef.current.sendWebRtcSignal({
      channel: 'mirror',
      signalType: 'request-declined',
      senderRole: selfRole,
    });
  }, [selfRole]);

  const acceptPeerScreenRequestRef = useRef(acceptPeerScreenRequest);
  acceptPeerScreenRequestRef.current = acceptPeerScreenRequest;
  const declinePeerScreenRequestRef = useRef(declinePeerScreenRequest);
  declinePeerScreenRequestRef.current = declinePeerScreenRequest;

  // Handle outside-app Desktop Dynamic Island / Toast decisions for incoming screen share requests
  useEffect(() => {
    if (selfRole !== 'pc') return;
    const onPromptDecision = (ev: Event) => {
      try {
        const raw = (ev as CustomEvent<string>).detail;
        if (!raw) return;
        const b64 = raw.replace(/-/g, '+').replace(/_/g, '/');
        const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
        const parsed = JSON.parse(atob(b64 + pad)) as {
          kind?: string;
          accepted?: boolean | null;
        };
        if (parsed.kind !== 'mirror-request' && parsed.kind !== 'mirror') return;
        if (parsed.accepted === true) {
          void acceptPeerScreenRequestRef.current();
        } else if (parsed.accepted === false) {
          declinePeerScreenRequestRef.current();
        }
      } catch {
        // Ignore malformed prompt decision
      }
    };
    window.addEventListener('ad-rusty-prompt-decision', onPromptDecision);
    return () => window.removeEventListener('ad-rusty-prompt-decision', onPromptDecision);
  }, [selfRole]);

  return (
    <MirrorStreamContext.Provider
      value={{
        streaming,
        receiving,
        active,
        shareAccepted,
        incomingShareRequest,
        incomingScreenRequest,
        outgoingShareRequestPending,
        remoteFrameUrl,
        mjpegStreamUrl,
        mirrorQuality,
        setMirrorQuality,
        muted,
        volume,
        shareAudioOnCast,
        setShareAudioOnCast,
        rotation,
        fillMode,
        interactiveControl,
        tapDot,
        hasStream: Boolean(streamRef.current),
        setMuted,
        setVolume,
        setRotation,
        rotateScreen,
        setFillMode,
        setInteractiveControl,
        attachVideo,
        startScreenShare,
        stopMirror,
        acceptIncomingShare,
        declineIncomingShare,
        requestPeerScreenShare,
        acceptPeerScreenRequest,
        declinePeerScreenRequest,
        sendAbsoluteClick,
        sendAbsoluteMove,
        sendSwipe,
        sendScroll,
        sendNav,
      }}
    >
      {children}
    </MirrorStreamContext.Provider>
  );
};

export function useMirrorStream(): MirrorStreamContextValue {
  const ctx = useContext(MirrorStreamContext);
  if (!ctx) {
    throw new Error('useMirrorStream must be used within MirrorStreamProvider');
  }
  return ctx;
}
