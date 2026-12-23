import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { RustySessionApi } from './useRustySession';
import type { PeerRole } from '../types/rusty';
import { getAndroidNativeBridge } from '../lib/nativePermissions';

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

export type MirrorRotationAngle = 0 | 90 | 180 | 270;

interface MirrorStreamContextValue {
  streaming: boolean;
  receiving: boolean;
  active: boolean;
  muted: boolean;
  volume: number;
  rotation: MirrorRotationAngle;
  fillMode: 'contain' | 'cover';
  interactiveControl: boolean;
  tapDot: { x: number; y: number } | null;
  hasStream: boolean;
  remoteFrameUrl: string;
  setMuted: React.Dispatch<React.SetStateAction<boolean>>;
  setVolume: (vol: number) => void;
  setRotation: React.Dispatch<React.SetStateAction<MirrorRotationAngle>>;
  rotateScreen: (lockFullscreenOrientation?: boolean) => void;
  setFillMode: React.Dispatch<React.SetStateAction<'contain' | 'cover'>>;
  setInteractiveControl: React.Dispatch<React.SetStateAction<boolean>>;
  attachVideo: (el: HTMLVideoElement | null) => void;
  startScreenShare: () => Promise<void>;
  stopMirror: () => void;
  sendAbsoluteClick: (xRatio: number, yRatio: number, button?: 'left' | 'right' | 'double') => void;
  sendAbsoluteMove: (xRatio: number, yRatio: number) => void;
  sendScroll: (scrollY: number) => void;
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
 * - Keeps WebRTC RTCPeerConnection + MediaStream alive across ALL tab/Home navigation.
 * - Stream only ends when explicitly stopped by host or when the session disconnects.
 */
export const MirrorStreamProvider: React.FC<MirrorStreamProviderProps> = ({
  session,
  selfRole,
  children,
}) => {
  const [streaming, setStreaming] = useState(false);
  const [receiving, setReceiving] = useState(false);
  const [remoteFrameUrl, setRemoteFrameUrl] = useState<string>('');
  const [muted, setMuted] = useState(false);
  const [volume, setVolumeState] = useState(1);
  const [rotation, setRotation] = useState<MirrorRotationAngle>(0);
  const [fillMode, setFillMode] = useState<'contain' | 'cover'>('contain');
  const [interactiveControl, setInteractiveControl] = useState(true);
  const [tapDot, setTapDot] = useState<{ x: number; y: number } | null>(null);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const mountedVideosRef = useRef<Set<HTMLVideoElement>>(new Set());
  const volumeRef = useRef(1);
  const mutedRef = useRef(false);
  const streamingRef = useRef(false);

  volumeRef.current = volume;
  mutedRef.current = muted;
  streamingRef.current = streaming;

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
  }, [muted, streaming, volume]);

  const attachVideo = useCallback(
    (el: HTMLVideoElement | null) => {
      if (!el) return;
      mountedVideosRef.current.add(el);
      if (streamRef.current && el.srcObject !== streamRef.current) {
        el.srcObject = streamRef.current;
        el.muted = mutedRef.current || streamingRef.current;
        el.volume = volumeRef.current;
        void el.play().catch(() => {});
      }
    },
    []
  );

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
    setStreaming(false);
    setReceiving(false);
  }, [syncStreamToAllVideos]);

  // Clean up only if the entire workspace unmounts or user disconnects
  useEffect(() => cleanup, [cleanup]);

  useEffect(() => {
    if (session.phase === 'disconnected') {
      cleanup();
    }
  }, [session.phase, cleanup]);

  // Visual tap ripple feedback on receiving side
  useEffect(() => {
    return session.subscribeMirrorControl((ev) => {
      if (
        (ev.kind === 'tap' || ev.kind === 'click') &&
        typeof ev.xRatio === 'number' &&
        typeof ev.yRatio === 'number'
      ) {
        setTapDot({ x: ev.xRatio * 100, y: ev.yRatio * 100 });
        window.setTimeout(() => setTapDot(null), 260);
      } else if (ev.kind === 'nav' && ev.navAction) {
        session.pushToast(`Key · ${ev.navAction.toUpperCase()}`, undefined, 'neutral');
      }
    });
  }, [session]);

  // Persistent WebRTC Mirror signaling listener (always active across tabs!)
  useEffect(() => {
    return session.subscribeWebRtc(async (signal) => {
      if (signal.channel !== 'mirror') return;
      try {
        if (signal.signalType === 'stop') {
          cleanup();
          return;
        }
        if (signal.signalType === 'frame' && typeof (signal as { frame?: string }).frame === 'string') {
          setReceiving(true);
          setRemoteFrameUrl((signal as { frame?: string }).frame || '');
          return;
        }
        if (signal.signalType === 'offer' && signal.sdp) {
          cleanup();
          const pc = new RTCPeerConnection(RTC_CONFIG);
          pcRef.current = pc;
          pc.onicecandidate = (e) => {
            if (e.candidate) {
              session.sendWebRtcSignal({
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
              syncStreamToAllVideos(remote);
            }
          };
          await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          session.sendWebRtcSignal({
            channel: 'mirror',
            signalType: 'answer',
            sdp: answer,
            senderRole: selfRole,
          });
        } else if (signal.signalType === 'answer' && signal.sdp && pcRef.current) {
          await pcRef.current.setRemoteDescription(new RTCSessionDescription(signal.sdp));
        } else if (signal.signalType === 'ice' && signal.candidate && pcRef.current) {
          await pcRef.current.addIceCandidate(new RTCIceCandidate(signal.candidate));
        }
      } catch {
        // Ignore transient ICE errors
      }
    });
  }, [session, selfRole, cleanup, syncStreamToAllVideos]);

  useEffect(() => {
    if (selfRole !== 'mobile') return;
    const onFrame = (ev: Event) => {
      const dataUrl = (ev as CustomEvent<string>).detail;
      if (!dataUrl) return;
      setRemoteFrameUrl(dataUrl);
      session.sendWebRtcSignal({
        channel: 'mirror',
        signalType: 'frame',
        frame: dataUrl,
        senderRole: 'mobile',
      } as unknown as Parameters<typeof session.sendWebRtcSignal>[0]);
    };
    const onCastState = (ev: Event) => {
      const active = Boolean((ev as CustomEvent<{ active?: boolean }>).detail?.active);
      setStreaming(active);
      if (!active) {
        setRemoteFrameUrl('');
        session.sendWebRtcSignal({ channel: 'mirror', signalType: 'stop', senderRole: 'mobile' });
      }
    };
    window.addEventListener('ad-rusty-screen-frame', onFrame);
    window.addEventListener('ad-rusty-screen-cast-state', onCastState);
    return () => {
      window.removeEventListener('ad-rusty-screen-frame', onFrame);
      window.removeEventListener('ad-rusty-screen-cast-state', onCastState);
    };
  }, [selfRole, session]);

  const startScreenShare = useCallback(async () => {
    cleanup();
    const androidBridge = selfRole === 'mobile' ? getAndroidNativeBridge() : null;
    if (androidBridge?.startScreenCast) {
      androidBridge.startScreenCast();
      return;
    }
    if (!navigator.mediaDevices?.getDisplayMedia) {
      if (selfRole === 'mobile') {
        session.sendWebRtcSignal({
          channel: 'mirror',
          signalType: 'request-phone-mirror',
          senderRole: 'mobile',
          appName: 'Phone Screen (scrcpy)',
        });
        session.pushToast(
          'Launching Phone Mirror on PC',
          'Starting scrcpy on your connected PC',
          'accent'
        );
      } else {
        session.pushToast(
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
      syncStreamToAllVideos(stream);

      const pc = new RTCPeerConnection(RTC_CONFIG);
      pcRef.current = pc;
      stream.getTracks().forEach((t) => pc.addTrack(t, stream));
      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        session.sendWebRtcSignal({ channel: 'mirror', signalType: 'stop', senderRole: selfRole });
        cleanup();
      });
      pc.onicecandidate = (e) => {
        if (e.candidate) {
          session.sendWebRtcSignal({
            channel: 'mirror',
            signalType: 'ice',
            candidate: e.candidate.toJSON(),
            senderRole: selfRole,
          });
        }
      };
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      session.sendWebRtcSignal({
        channel: 'mirror',
        signalType: 'offer',
        sdp: offer,
        senderRole: selfRole,
      });
    } catch {
      session.pushToast('Screen share cancelled', undefined, 'neutral');
    }
  }, [cleanup, selfRole, session, syncStreamToAllVideos]);

  const stopMirror = useCallback(() => {
    if (selfRole === 'mobile') {
      getAndroidNativeBridge()?.stopScreenCast?.();
    }
    session.sendWebRtcSignal({ channel: 'mirror', signalType: 'stop', senderRole: selfRole });
    cleanup();
  }, [cleanup, selfRole, session]);

  const rotateScreen = useCallback((lockFullscreenOrientation = false) => {
    setRotation((prev) => {
      const next = (((prev + 90) % 360) as MirrorRotationAngle);
      try {
        const orient = screen.orientation as unknown as {
          lock?: (mode: string) => Promise<void>;
        };
        if (lockFullscreenOrientation && orient?.lock) {
          void orient.lock(next === 90 || next === 270 ? 'landscape' : 'portrait').catch(() => {});
        }
      } catch {
        // CSS rotation handles every platform cleanly
      }
      return next;
    });
  }, []);

  const sendAbsoluteClick = useCallback(
    (xRatio: number, yRatio: number, button: 'left' | 'right' | 'double' = 'left') => {
      const clampedX = Math.max(0, Math.min(1, xRatio));
      const clampedY = Math.max(0, Math.min(1, yRatio));
      setTapDot({ x: clampedX * 100, y: clampedY * 100 });
      window.setTimeout(() => setTapDot(null), 260);
      session.sendMirrorControl({
        kind: 'click',
        xRatio: Number(clampedX.toFixed(4)),
        yRatio: Number(clampedY.toFixed(4)),
        button,
        timestamp: Date.now(),
      });
    },
    [session]
  );

  const sendAbsoluteMove = useCallback(
    (xRatio: number, yRatio: number) => {
      const clampedX = Math.max(0, Math.min(1, xRatio));
      const clampedY = Math.max(0, Math.min(1, yRatio));
      session.sendMirrorControl({
        kind: 'move',
        xRatio: Number(clampedX.toFixed(4)),
        yRatio: Number(clampedY.toFixed(4)),
        timestamp: Date.now(),
      });
    },
    [session]
  );

  const sendScroll = useCallback(
    (scrollY: number) => {
      session.sendMirrorControl({
        kind: 'scroll',
        scrollY,
        timestamp: Date.now(),
      });
    },
    [session]
  );

  const sendNav = useCallback(
    (navAction: 'back' | 'home' | 'recents') => {
      session.sendMirrorControl({ kind: 'nav', navAction, timestamp: Date.now() });
    },
    [session]
  );

  const active = streaming || receiving || Boolean(remoteFrameUrl);

  return (
    <MirrorStreamContext.Provider
      value={{
        streaming,
        receiving,
        active,
        remoteFrameUrl,
        muted,
        volume,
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
        sendAbsoluteClick,
        sendAbsoluteMove,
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
