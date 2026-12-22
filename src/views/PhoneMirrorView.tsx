import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Circle,
  GripHorizontal,
  Maximize2,
  Minimize2,
  PictureInPicture2,
  Radio,
  Square,
  StopCircle,
  Terminal,
  Volume2,
  VolumeX,
  X,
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
  const [floating, setFloating] = useState(false);
  const [floatPos, setFloatPos] = useState({ x: 40, y: 84 });
  const [tapDot, setTapDot] = useState<{ x: number; y: number } | null>(null);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const floatVideoRef = useRef<HTMLVideoElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragOriginRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  const syncStreamToVideos = useCallback((stream: MediaStream | null) => {
    if (videoRef.current) {
      videoRef.current.srcObject = stream;
      if (stream) void videoRef.current.play().catch(() => {});
    }
    if (floatVideoRef.current) {
      floatVideoRef.current.srcObject = stream;
      if (stream) void floatVideoRef.current.play().catch(() => {});
    }
  }, []);

  useEffect(() => {
    if (floating && streamRef.current && floatVideoRef.current) {
      floatVideoRef.current.srcObject = streamRef.current;
      void floatVideoRef.current.play().catch(() => {});
    }
  }, [floating]);

  const cleanup = useCallback(() => {
    pcRef.current?.close();
    pcRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    syncStreamToVideos(null);
    setStreaming(false);
    setReceiving(false);
  }, [syncStreamToVideos]);

  useEffect(() => cleanup, [cleanup]);

  useEffect(() => {
    return session.subscribeMirrorControl((ev) => {
      if (ev.kind === 'tap' && typeof ev.xRatio === 'number' && typeof ev.yRatio === 'number') {
        setTapDot({ x: ev.xRatio * 100, y: ev.yRatio * 100 });
        window.setTimeout(() => setTapDot(null), 260);
      } else if (ev.kind === 'nav' && ev.navAction) {
        session.pushToast(`Key · ${ev.navAction.toUpperCase()}`, undefined, 'neutral');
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
            if (remote) {
              streamRef.current = remote;
              syncStreamToVideos(remote);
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
  }, [session, selfRole, cleanup, syncStreamToVideos]);

  // Strictly real-time screen capture (never hijacks rear camera!)
  const startScreenShare = async () => {
    cleanup();
    if (!navigator.mediaDevices?.getDisplayMedia) {
      session.pushToast(
        'Mobile browsers block web screen capture',
        'Use Native scrcpy on your PC to mirror your full Android screen & audio',
        'warning'
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 60 } },
        audio: true,
      });
      streamRef.current = stream;
      syncStreamToVideos(stream);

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
      session.pushToast('Screen share cancelled', undefined, 'neutral');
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

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (stageRef.current?.requestFullscreen) {
        await stageRef.current.requestFullscreen();
      }
    } catch {
      // Ignore fullscreen denial
    }
  };

  const popOutVideo = async () => {
    const v = videoRef.current;
    if (v && typeof v.requestPictureInPicture === 'function' && (streaming || receiving)) {
      try {
        await v.requestPictureInPicture();
        return;
      } catch {
        // Fallback to in-app draggable floating phone frame
      }
    }
    setFloating((f) => !f);
  };

  const handleDragStart = (e: React.PointerEvent<HTMLDivElement>) => {
    dragOriginRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: floatPos.x,
      origY: floatPos.y,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleDragMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragOriginRef.current) return;
    const dx = e.clientX - dragOriginRef.current.startX;
    const dy = e.clientY - dragOriginRef.current.startY;
    setFloatPos({
      x: Math.max(12, Math.min(window.innerWidth - 320, dragOriginRef.current.origX + dx)),
      y: Math.max(12, Math.min(window.innerHeight - 160, dragOriginRef.current.origY + dy)),
    });
  };

  const handleDragEnd = () => {
    dragOriginRef.current = null;
  };

  const active = streaming || receiving;

  return (
    <div className="max-w-4xl mx-auto space-y-4">
      <div
        ref={stageRef}
        onClick={handleTap}
        className="relative w-full aspect-video rounded-2xl surface-card overflow-hidden flex items-center justify-center cursor-pointer"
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
            <Radio className="w-8 h-8 text-zinc-400" strokeWidth={1.6} />
            <p className="text-sm text-zinc-400 max-w-sm">
              {selfRole === 'mobile'
                ? 'Mirror your live phone screen & audio directly to PC'
                : 'Control your real phone screen & audio live over LAN'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <RustButton variant="primary" size="md" onClick={() => void startScreenShare()}>
                <Radio className="w-4 h-4" />
                {selfRole === 'mobile' ? 'Share Screen' : 'Live Screen Mirror'}
              </RustButton>
              {selfRole === 'pc' && (
                <RustButton variant="secondary" size="md" onClick={session.triggerNativeScrcpy}>
                  <Terminal className="w-4 h-4 text-zinc-300" />
                  Native scrcpy
                </RustButton>
              )}
            </div>
          </div>
        )}

        {tapDot && (
          <span
            style={{ left: `${tapDot.x}%`, top: `${tapDot.y}%` }}
            className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 w-9 h-9 rounded-full border-2 border-[#EA580C] bg-[#EA580C]/20"
          />
        )}
      </div>

      {/* Controls Bar: Android Nav + Fullscreen + Floating External Phone */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2">
          <RustButton variant="secondary" size="sm" onClick={() => sendNav('back')} aria-label="Back">
            <ArrowLeft className="w-4 h-4" />
          </RustButton>
          <RustButton variant="secondary" size="sm" onClick={() => sendNav('home')} aria-label="Home">
            <Circle className="w-4 h-4" />
          </RustButton>
          <RustButton variant="secondary" size="sm" onClick={() => sendNav('recents')} aria-label="Recents">
            <Square className="w-4 h-4" />
          </RustButton>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <RustButton variant="secondary" size="sm" onClick={() => setMuted((m) => !m)}>
            {muted ? <VolumeX className="w-4 h-4 text-zinc-400" /> : <Volume2 className="w-4 h-4 text-zinc-200" />}
            {muted ? 'Muted' : 'Audio'}
          </RustButton>

          {selfRole === 'pc' && (
            <>
              <RustButton variant="secondary" size="sm" onClick={() => setFloating((f) => !f)}>
                {floating ? <Minimize2 className="w-4 h-4" /> : <PictureInPicture2 className="w-4 h-4" />}
                {floating ? 'Dock Phone' : 'Floating Phone'}
              </RustButton>

              <RustButton variant="secondary" size="sm" onClick={() => void toggleFullscreen()}>
                <Maximize2 className="w-4 h-4" />
                Fullscreen
              </RustButton>
            </>
          )}

          {streaming && (
            <RustButton variant="danger" size="sm" onClick={stopMirror}>
              <StopCircle className="w-4 h-4" />
              Stop
            </RustButton>
          )}
        </div>
      </div>

      {/* Draggable Floating External Phone Bezel Window on Desktop */}
      {floating && selfRole === 'pc' && (
        <div
          style={{ left: floatPos.x, top: floatPos.y }}
          className="fixed z-50 w-[290px] rounded-[28px] bg-[#0E0E12] border border-white/[0.12] shadow-[0_24px_70px_rgba(0,0,0,0.85)] overflow-hidden select-none"
        >
          {/* Draggable Title Bar */}
          <div
            onPointerDown={handleDragStart}
            onPointerMove={handleDragMove}
            onPointerUp={handleDragEnd}
            className="h-10 px-3.5 bg-[#15151B] border-b border-white/[0.06] flex items-center justify-between cursor-grab active:cursor-grabbing"
          >
            <div className="flex items-center gap-2 text-xs font-medium text-zinc-300">
              <GripHorizontal className="w-4 h-4 text-zinc-500" />
              <span>Phone Control</span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => void popOutVideo()}
                aria-label="Pop out PiP"
                className="w-7 h-7 rounded-lg hover:bg-white/[0.08] text-zinc-400 hover:text-white flex items-center justify-center"
              >
                <PictureInPicture2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setFloating(false)}
                aria-label="Close floating phone"
                className="w-7 h-7 rounded-lg hover:bg-white/[0.08] text-zinc-400 hover:text-white flex items-center justify-center"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Interactive Phone Screen Area */}
          <div
            onClick={handleTap}
            className="relative w-full aspect-[9/16] max-h-[460px] bg-black flex items-center justify-center cursor-pointer"
          >
            <video
              ref={floatVideoRef}
              autoPlay
              playsInline
              muted={muted || streaming}
              className={`w-full h-full object-contain ${active ? 'block' : 'hidden'}`}
            />
            {!active && (
              <div className="px-5 text-center space-y-3">
                <p className="text-xs text-zinc-400">
                  Start Live Screen Mirror or Native scrcpy to control your phone here
                </p>
                <RustButton variant="primary" size="sm" onClick={() => void startScreenShare()}>
                  Start Mirror
                </RustButton>
              </div>
            )}
            {tapDot && (
              <span
                style={{ left: `${tapDot.x}%`, top: `${tapDot.y}%` }}
                className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 w-8 h-8 rounded-full border-2 border-[#EA580C] bg-[#EA580C]/20"
              />
            )}
          </div>

          {/* Bottom Android Nav Bar */}
          <div className="h-11 bg-[#121217] border-t border-white/[0.06] grid grid-cols-3 items-center px-4">
            <button
              type="button"
              onClick={() => sendNav('back')}
              aria-label="Back"
              className="h-8 rounded-lg hover:bg-white/[0.06] text-zinc-300 flex items-center justify-center"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => sendNav('home')}
              aria-label="Home"
              className="h-8 rounded-lg hover:bg-white/[0.06] text-zinc-300 flex items-center justify-center"
            >
              <Circle className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => sendNav('recents')}
              aria-label="Recents"
              className="h-8 rounded-lg hover:bg-white/[0.06] text-zinc-300 flex items-center justify-center"
            >
              <Square className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
