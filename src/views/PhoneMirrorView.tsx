import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Circle,
  Radio,
  Square,
  StopCircle,
  Terminal,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import type { PeerRole } from '../types/rusty';
import { RustButton } from '../components/RustButton';

interface PhoneMirrorViewProps {
  session: RustySessionApi;
  selfRole: PeerRole;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

export const PhoneMirrorView: React.FC<PhoneMirrorViewProps> = ({ session, selfRole }) => {
  const [streaming, setStreaming] = useState(false);
  const [receiving, setReceiving] = useState(false);
  const [muted, setMuted] = useState(false);
  const [tapDot, setTapDot] = useState<{ x: number; y: number } | null>(null);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const cleanup = useCallback(() => {
    pcRef.current?.close();
    pcRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setStreaming(false);
    setReceiving(false);
  }, []);

  useEffect(() => cleanup, [cleanup]);

  useEffect(() => {
    return session.subscribeMirrorControl((ev) => {
      if (ev.kind === 'tap' && typeof ev.xRatio === 'number' && typeof ev.yRatio === 'number') {
        setTapDot({ x: ev.xRatio * 100, y: ev.yRatio * 100 });
        window.setTimeout(() => setTapDot(null), 260);
      } else if (ev.kind === 'nav' && ev.navAction) {
        session.pushToast(`Key · ${ev.navAction.toUpperCase()}`, undefined, 'accent');
      }
    });
  }, [session]);

  useEffect(() => {
    return session.subscribeWebRtc(async (signal) => {
      if (signal.channel !== 'mirror') return;
      try {
        if (signal.signalType === 'stop') {
          cleanup();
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
            if (videoRef.current && remote) {
              videoRef.current.srcObject = remote;
              void videoRef.current.play().catch(() => {});
              setReceiving(true);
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
  }, [session, selfRole, cleanup]);

  const startMirror = async () => {
    cleanup();
    try {
      let stream: MediaStream;
      if (navigator.mediaDevices?.getDisplayMedia) {
        stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      } else {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
          audio: true,
        });
      }
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        void videoRef.current.play().catch(() => {});
      }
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
      setStreaming(true);
    } catch {
      session.pushToast('Grant screen or camera permission to mirror', undefined, 'warning');
    }
  };

  const stopMirror = () => {
    session.sendWebRtcSignal({ channel: 'mirror', signalType: 'stop', senderRole: selfRole });
    cleanup();
  };

  const handleTap = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const xRatio = (e.clientX - rect.left) / rect.width;
    const yRatio = (e.clientY - rect.top) / rect.height;
    setTapDot({ x: xRatio * 100, y: yRatio * 100 });
    window.setTimeout(() => setTapDot(null), 260);
    session.sendMirrorControl({
      kind: 'tap',
      xRatio: Number(xRatio.toFixed(3)),
      yRatio: Number(yRatio.toFixed(3)),
      timestamp: Date.now(),
    });
  };

  const sendNav = (navAction: 'back' | 'home' | 'recents') => {
    session.sendMirrorControl({ kind: 'nav', navAction, timestamp: Date.now() });
  };

  const active = streaming || receiving;

  return (
    <div className="max-w-4xl mx-auto space-y-4">
      <div
        onClick={handleTap}
        className="relative w-full aspect-video rounded-3xl glass-panel overflow-hidden flex items-center justify-center cursor-pointer"
      >
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted={muted || streaming}
          className={`w-full h-full object-contain bg-black ${active ? 'block' : 'hidden'}`}
        />

        {!active && (
          <div className="flex flex-col items-center gap-4 px-6 text-center">
            <div className="w-14 h-14 rounded-2xl bg-[#EA580C]/15 flex items-center justify-center text-[#FF8A3D]">
              <Radio className="w-6 h-6" />
            </div>
            <p className="text-sm text-zinc-300">
              {selfRole === 'mobile'
                ? 'Share phone screen & audio live to your PC'
                : 'Live scrcpy + sndcpy phone mirror'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <RustButton variant="primary" size="md" onClick={() => void startMirror()}>
                <Radio className="w-4 h-4" />
                {selfRole === 'mobile' ? 'Share Screen' : 'Live Capture'}
              </RustButton>
              {selfRole === 'pc' && (
                <RustButton variant="glass" size="md" onClick={session.triggerNativeScrcpy}>
                  <Terminal className="w-4 h-4 text-[#FF8A3D]" />
                  Native scrcpy
                </RustButton>
              )}
            </div>
          </div>
        )}

        {tapDot && (
          <span
            style={{ left: `${tapDot.x}%`, top: `${tapDot.y}%` }}
            className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 w-10 h-10 rounded-full border-2 border-[#FF7A33] bg-[#EA580C]/25"
          />
        )}
      </div>

      {/* Minimal Android Nav + Audio Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2">
          <RustButton variant="glass" size="sm" onClick={() => sendNav('back')} aria-label="Back">
            <ArrowLeft className="w-4 h-4" />
          </RustButton>
          <RustButton variant="glass" size="sm" onClick={() => sendNav('home')} aria-label="Home">
            <Circle className="w-4 h-4" />
          </RustButton>
          <RustButton variant="glass" size="sm" onClick={() => sendNav('recents')} aria-label="Recents">
            <Square className="w-4 h-4" />
          </RustButton>
        </div>

        <div className="flex items-center gap-2">
          <RustButton variant="glass" size="sm" onClick={() => setMuted((m) => !m)}>
            {muted ? <VolumeX className="w-4 h-4 text-[#FF8A3D]" /> : <Volume2 className="w-4 h-4" />}
            {muted ? 'Muted' : 'Audio'}
          </RustButton>
          {streaming && (
            <RustButton variant="danger" size="sm" onClick={stopMirror}>
              <StopCircle className="w-4 h-4" />
              Stop
            </RustButton>
          )}
        </div>
      </div>
    </div>
  );
};
