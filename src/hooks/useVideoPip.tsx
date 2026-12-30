import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { RustySessionApi } from './useRustySession';
import type { PeerRole } from '../types/rusty';
import { notifyOutsideAppAccessRequest } from '../lib/accessNotifications';

const LAN_RTC_CONFIG: RTCConfiguration = {
  iceServers: [],
  bundlePolicy: 'max-bundle',
  rtcpMuxPolicy: 'require',
};

const WAN_RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
  bundlePolicy: 'max-bundle',
};

function getFastRtcConfig(): RTCConfiguration {
  if (typeof window !== 'undefined') {
    const h = window.location.hostname;
    if (
      h === '127.0.0.1' ||
      h === 'localhost' ||
      h.startsWith('192.168.') ||
      h.startsWith('10.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(h)
    ) {
      return LAN_RTC_CONFIG;
    }
  }
  return WAN_RTC_CONFIG;
}

function tuneLowLatencySender(pc: RTCPeerConnection) {
  pc.getSenders().forEach((sender) => {
    if (sender.track?.kind !== 'video') return;
    try {
      const params = sender.getParameters();
      if (!params.encodings || params.encodings.length === 0) {
        params.encodings = [{}];
      }
      params.encodings[0].maxBitrate = 7_500_000;
      params.encodings[0].maxFramerate = 60;
      (params as unknown as { degradationPreference?: string }).degradationPreference =
        'maintain-framerate';
      void sender.setParameters(params).catch(() => {});
    } catch {
      // Ignore browser-specific parameter limits
    }
  });
}

function tuneLowLatencyReceiver(receiver: RTCRtpReceiver) {
  try {
    const r = receiver as unknown as {
      playoutDelayHint?: number;
      jitterBufferTarget?: number;
    };
    if ('playoutDelayHint' in r) r.playoutDelayHint = 0.015;
    if ('jitterBufferTarget' in r) r.jitterBufferTarget = 15;
  } catch {
    // Ignore
  }
}

interface VideoPipContextValue {
  streaming: boolean;
  receiving: boolean;
  requestingFromPc: boolean;
  incomingPhoneRequest: boolean;
  muted: boolean;
  cropFill: boolean;
  localVideoUrl: string | null;
  hasVideo: boolean;
  floatingOpen: boolean;
  setMuted: React.Dispatch<React.SetStateAction<boolean>>;
  setCropFill: React.Dispatch<React.SetStateAction<boolean>>;
  setLocalVideoUrl: React.Dispatch<React.SetStateAction<string | null>>;
  setFloatingOpen: React.Dispatch<React.SetStateAction<boolean>>;
  attachVideo: (el: HTMLVideoElement | null) => void;
  startTabCast: () => Promise<void>;
  startLocalVideoStream: (el: HTMLVideoElement) => Promise<void>;
  requestPcVideoFromPhone: () => void;
  stopCast: () => void;
}

const VideoPipContext = createContext<VideoPipContextValue | null>(null);

interface VideoPipProviderProps {
  session: RustySessionApi;
  selfRole: PeerRole;
  children: React.ReactNode;
}

/**
 * Persistent App-Level Low-Latency Video PiP Provider:
 * - Keeps WebRTC video + stream alive when user switches tabs or minimizes into Floating PiP
 * - Uses LAN zero-STUN ICE + motion contentHint + 15ms playoutDelayHint for instant playback
 */
export const VideoPipProvider: React.FC<VideoPipProviderProps> = ({
  session,
  selfRole,
  children,
}) => {
  const [streaming, setStreaming] = useState(false);
  const [receiving, setReceiving] = useState(false);
  const [requestingFromPc, setRequestingFromPc] = useState(false);
  const [incomingPhoneRequest, setIncomingPhoneRequest] = useState(false);
  const [muted, setMuted] = useState(false);
  const [cropFill, setCropFill] = useState(false);
  const [localVideoUrl, setLocalVideoUrl] = useState<string | null>(null);
  const [floatingOpen, setFloatingOpen] = useState(false);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const videoElementsRef = useRef<Set<HTMLVideoElement>>(new Set());
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const streamingRef = useRef(streaming);
  streamingRef.current = streaming;

  const syncAllVideoEls = useCallback(
    (stream: MediaStream | null, localUrl: string | null) => {
      videoElementsRef.current.forEach((v) => {
        try {
          if (stream) {
            if (v.srcObject !== stream) v.srcObject = stream;
            v.muted = mutedRef.current || streamingRef.current;
            void v.play().catch(() => {});
          } else {
            v.srcObject = null;
            if (localUrl && v.src !== localUrl) {
              v.src = localUrl;
              v.muted = mutedRef.current;
              void v.play().catch(() => {});
            } else if (!localUrl) {
              v.removeAttribute('src');
            }
          }
        } catch {
          // Ignore media attach errors
        }
      });
    },
    []
  );

  const attachVideo = useCallback(
    (el: HTMLVideoElement | null) => {
      if (!el) return;
      videoElementsRef.current.add(el);
      if (streamRef.current) {
        if (el.srcObject !== streamRef.current) {
          el.srcObject = streamRef.current;
        }
        el.muted = mutedRef.current || streamingRef.current;
        void el.play().catch(() => {});
      } else if (localVideoUrl) {
        if (el.src !== localVideoUrl) {
          el.src = localVideoUrl;
        }
        el.muted = mutedRef.current;
        void el.play().catch(() => {});
      }
    },
    [localVideoUrl]
  );

  useEffect(() => {
    videoElementsRef.current.forEach((v) => {
      try {
        v.muted = muted || streaming;
      } catch {
        // Ignore
      }
    });
  }, [muted, streaming]);

  useEffect(() => {
    const id = window.setInterval(() => {
      videoElementsRef.current.forEach((v) => {
        if (!v.isConnected) videoElementsRef.current.delete(v);
      });
    }, 5000);
    return () => window.clearInterval(id);
  }, []);

  const cleanup = useCallback(() => {
    pcRef.current?.close();
    pcRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    syncAllVideoEls(null, null);
    setStreaming(false);
    setReceiving(false);
    setRequestingFromPc(false);
    setIncomingPhoneRequest(false);
  }, [syncAllVideoEls]);

  useEffect(() => cleanup, [cleanup]);

  const publishMediaStream = useCallback(
    async (stream: MediaStream) => {
      stream.getVideoTracks().forEach((track) => {
        try {
          track.contentHint = 'motion';
        } catch {
          // Ignore
        }
      });
      streamRef.current = stream;
      syncAllVideoEls(stream, null);

      const pc = new RTCPeerConnection(getFastRtcConfig());
      pcRef.current = pc;
      stream.getTracks().forEach((t) => pc.addTrack(t, stream));
      tuneLowLatencySender(pc);

      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        sessionRef.current.sendWebRtcSignal({
          channel: 'pip',
          signalType: 'stop',
          senderRole: selfRole,
        });
        cleanup();
      });

      pc.onicecandidate = (e) => {
        if (e.candidate) {
          sessionRef.current.sendWebRtcSignal({
            channel: 'pip',
            signalType: 'ice',
            candidate: e.candidate.toJSON(),
            senderRole: selfRole,
          });
        }
      };

      const offer = await pc.createOffer({
        offerToReceiveAudio: false,
        offerToReceiveVideo: false,
      });
      await pc.setLocalDescription(offer);
      sessionRef.current.sendWebRtcSignal({
        channel: 'pip',
        signalType: 'offer',
        sdp: offer,
        senderRole: selfRole,
      });
      setStreaming(true);
      setIncomingPhoneRequest(false);
    },
    [cleanup, selfRole, syncAllVideoEls]
  );

  const startTabCast = useCallback(async () => {
    cleanup();
    try {
      if (!navigator.mediaDevices?.getDisplayMedia) {
        sessionRef.current.pushToast('Browser tab capture unavailable here', undefined, 'warning');
        return;
      }
      const constraints = {
        video: {
          frameRate: { ideal: 60, max: 60 },
        },
        audio: true,
        preferCurrentTab: false,
        surfaceSwitching: 'include',
        systemAudio: 'include',
      } as DisplayMediaStreamOptions;

      const stream = await navigator.mediaDevices.getDisplayMedia(constraints);
      await publishMediaStream(stream);
    } catch {
      // Cancelled by user
    }
  }, [cleanup, publishMediaStream]);

  const startLocalVideoStream = useCallback(
    async (el: HTMLVideoElement) => {
      try {
        const captureFn =
          (el as unknown as { captureStream?: (fps?: number) => MediaStream }).captureStream ||
          (el as unknown as { mozCaptureStream?: () => MediaStream }).mozCaptureStream;
        if (!captureFn) {
          sessionRef.current.pushToast('Direct video stream unsupported in this browser', undefined, 'warning');
          return;
        }
        const stream = captureFn.call(el, 60);
        if (!stream || stream.getVideoTracks().length === 0) return;
        await publishMediaStream(stream);
        sessionRef.current.pushToast('Casting direct video', 'Zero browser borders', 'accent');
      } catch {
        // Ignore
      }
    },
    [publishMediaStream]
  );

  const subscribeWebRtc = session.subscribeWebRtc;
  useEffect(() => {
    return subscribeWebRtc(async (signal) => {
      if (signal.channel !== 'pip') return;
      try {
        if (signal.signalType === 'stop') {
          cleanup();
          return;
        }
        if (signal.signalType === 'request' && selfRole === 'pc') {
          setIncomingPhoneRequest(true);
          notifyOutsideAppAccessRequest({
            selfRole: 'pc',
            kind: 'pip',
            title: 'Phone requested Video PiP',
            subtitle: 'Accept to cast a PC video tab or decline',
          });
          return;
        }
        if (signal.signalType === 'offer' && signal.sdp) {
          if (selfRole === 'mobile') {
            notifyOutsideAppAccessRequest({
              selfRole: 'mobile',
              kind: 'pip',
              title: 'PC started Video PiP',
              subtitle: 'Tap to watch live in AD Rusty',
            });
          }
          cleanup();
          const pc = new RTCPeerConnection(getFastRtcConfig());
          pcRef.current = pc;
          pc.onicecandidate = (e) => {
            if (e.candidate) {
              sessionRef.current.sendWebRtcSignal({
                channel: 'pip',
                signalType: 'ice',
                candidate: e.candidate.toJSON(),
                senderRole: selfRole,
              });
            }
          };
          pc.ontrack = (e) => {
            tuneLowLatencyReceiver(e.receiver);
            const [remote] = e.streams;
            if (remote) {
              streamRef.current = remote;
              syncAllVideoEls(remote, null);
              setReceiving(true);
              setRequestingFromPc(false);
            }
          };
          await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          sessionRef.current.sendWebRtcSignal({
            channel: 'pip',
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
  }, [cleanup, selfRole, subscribeWebRtc, syncAllVideoEls]);

  const requestPcVideoFromPhone = useCallback(() => {
    setRequestingFromPc(true);
    sessionRef.current.sendWebRtcSignal({ channel: 'pip', signalType: 'request', senderRole: 'mobile' });
  }, []);

  const stopCast = useCallback(() => {
    sessionRef.current.sendWebRtcSignal({ channel: 'pip', signalType: 'stop', senderRole: selfRole });
    setLocalVideoUrl(null);
    setFloatingOpen(false);
    cleanup();
  }, [cleanup, selfRole]);

  const startTabCastRef = useRef(startTabCast);
  startTabCastRef.current = startTabCast;

  // Handle outside-app Desktop Dynamic Island / Toast decisions for incoming Video PiP requests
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
        if (parsed.kind !== 'pip') return;
        setIncomingPhoneRequest(false);
        if (parsed.accepted === true) {
          void startTabCastRef.current();
        }
      } catch {
        // Ignore malformed prompt decision
      }
    };
    window.addEventListener('ad-rusty-prompt-decision', onPromptDecision);
    return () => window.removeEventListener('ad-rusty-prompt-decision', onPromptDecision);
  }, [selfRole]);

  const hasVideo = streaming || receiving || Boolean(localVideoUrl);

  return (
    <VideoPipContext.Provider
      value={{
        streaming,
        receiving,
        requestingFromPc,
        incomingPhoneRequest,
        muted,
        cropFill,
        localVideoUrl,
        hasVideo,
        floatingOpen,
        setMuted,
        setCropFill,
        setLocalVideoUrl,
        setFloatingOpen,
        attachVideo,
        startTabCast,
        startLocalVideoStream,
        requestPcVideoFromPhone,
        stopCast,
      }}
    >
      {children}
    </VideoPipContext.Provider>
  );
};

export function useVideoPip(): VideoPipContextValue {
  const ctx = useContext(VideoPipContext);
  if (!ctx) {
    throw new Error('useVideoPip must be used within VideoPipProvider');
  }
  return ctx;
}
