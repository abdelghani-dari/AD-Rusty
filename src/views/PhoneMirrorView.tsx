import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Circle,
  Expand,
  GripHorizontal,
  Maximize2,
  Minimize2,
  PictureInPicture2,
  Radio,
  RotateCw,
  Shrink,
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
import { useBackHandler } from '../hooks/useBackStack';

interface PhoneMirrorViewProps {
  session: RustySessionApi;
  selfRole: PeerRole;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

type RotationAngle = 0 | 90 | 180 | 270;

export const PhoneMirrorView: React.FC<PhoneMirrorViewProps> = ({ session, selfRole }) => {
  const [streaming, setStreaming] = useState(false);
  const [receiving, setReceiving] = useState(false);
  const [muted, setMuted] = useState(false);
  const [floating, setFloating] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [rotation, setRotation] = useState<RotationAngle>(0);
  const [fillMode, setFillMode] = useState<'contain' | 'cover'>('contain');
  const [hudVisible, setHudVisible] = useState(true);
  const [floatPos, setFloatPos] = useState({ x: 40, y: 84 });
  const [tapDot, setTapDot] = useState<{ x: number; y: number } | null>(null);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fullVideoRef = useRef<HTMLVideoElement | null>(null);
  const floatVideoRef = useRef<HTMLVideoElement | null>(null);
  const dragOriginRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  const syncStreamToVideos = useCallback((stream: MediaStream | null) => {
    const targets = [videoRef.current, fullVideoRef.current, floatVideoRef.current];
    for (const v of targets) {
      if (v) {
        v.srcObject = stream;
        if (stream) void v.play().catch(() => {});
      }
    }
  }, []);

  useEffect(() => {
    if ((floating || isFullscreen) && streamRef.current) {
      syncStreamToVideos(streamRef.current);
    }
  }, [floating, isFullscreen, syncStreamToVideos]);

  // Listen for ESC key and phone hardware Back button while fullscreen
  const exitFullscreenMode = useCallback(() => {
    setIsFullscreen(false);
    try {
      if (document.fullscreenElement && document.exitFullscreen) {
        void document.exitFullscreen().catch(() => {});
      }
      const orient = screen.orientation as unknown as { unlock?: () => void };
      orient?.unlock?.();
    } catch {
      // Ignore
    }
  }, []);

  useBackHandler(isFullscreen, exitFullscreenMode);

  useEffect(() => {
    if (!isFullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') exitFullscreenMode();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isFullscreen, exitFullscreenMode]);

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

  const startScreenShare = async () => {
    cleanup();
    if (!navigator.mediaDevices?.getDisplayMedia) {
      session.pushToast(
        'Web screen capture unavailable on this browser',
        'Start sharing from your PC or use the installed app',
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

  const enterFullscreenMode = async () => {
    setIsFullscreen(true);
    setHudVisible(true);
    try {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      // Pseudo-fullscreen overlay still works seamlessly when Fullscreen API is restricted!
    }
  };

  const rotateScreen = () => {
    const next = (((rotation + 90) % 360) as RotationAngle);
    setRotation(next);
    try {
      const orient = screen.orientation as unknown as {
        lock?: (mode: string) => Promise<void>;
      };
      if (isFullscreen && orient?.lock) {
        void orient.lock(next === 90 || next === 270 ? 'landscape' : 'portrait').catch(() => {});
      }
    } catch {
      // CSS rotation fallback handles every platform cleanly
    }
  };

  const popOutVideo = async () => {
    const v = videoRef.current;
    if (v && typeof v.requestPictureInPicture === 'function' && (streaming || receiving)) {
      try {
        await v.requestPictureInPicture();
        return;
      } catch {
        // Fallback to in-app floating frame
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
  const isSideways = rotation === 90 || rotation === 270;

  return (
    <div className="max-w-4xl mx-auto space-y-4">
      {/* Main Interactive Mirror Stage */}
      <div
        onClick={handleTap}
        className="relative w-full aspect-video rounded-[18px] surface-card overflow-hidden flex items-center justify-center cursor-pointer bg-black"
      >
        <div
          style={{
            transform: `rotate(${rotation}deg)`,
            transition: 'transform 260ms cubic-bezier(0.16, 1, 0.3, 1)',
          }}
          className="w-full h-full flex items-center justify-center"
        >
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted={muted || streaming}
            className={`w-full h-full ${
              fillMode === 'cover' ? 'object-cover' : 'object-contain'
            } bg-black ${active ? 'block' : 'hidden'}`}
          />
        </div>

        {/* Floating Quick Fullscreen + Rotate pills over active stage */}
        {active && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute top-3 right-3 z-20 flex items-center gap-1.5"
          >
            <button
              type="button"
              onClick={rotateScreen}
              aria-label="Rotate screen"
              title={`Rotate (${rotation}°)`}
              className="h-9 px-3 rounded-xl bg-black/65 hover:bg-black/85 backdrop-blur-md text-white text-xs font-medium flex items-center gap-1.5 transition-colors"
            >
              <RotateCw className="w-3.5 h-3.5" />
              <span className="font-mono text-[11px]">{rotation}°</span>
            </button>
            <button
              type="button"
              onClick={() => void enterFullscreenMode()}
              aria-label="Enter fullscreen"
              className="w-9 h-9 rounded-xl bg-[#EA580C] hover:bg-[#FF7A33] text-white flex items-center justify-center shadow-lg transition-colors"
            >
              <Maximize2 className="w-4 h-4" />
            </button>
          </div>
        )}

        {!active && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex flex-col items-center gap-4 px-6 text-center"
          >
            <Radio className="w-8 h-8 text-zinc-400" strokeWidth={1.6} />
            <p className="text-sm text-zinc-400 max-w-sm">
              {selfRole === 'mobile'
                ? 'View your PC screen live with fullscreen & rotation'
                : 'Share or mirror your screen live over local Wi-Fi'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <RustButton variant="primary" size="md" onClick={() => void startScreenShare()}>
                <Radio className="w-4 h-4" />
                {selfRole === 'mobile' ? 'Share Screen' : 'Start Live Share'}
              </RustButton>
              {selfRole === 'pc' && (
                <RustButton variant="secondary" size="md" onClick={session.triggerNativeScrcpy}>
                  <Terminal className="w-4 h-4" />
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

      {/* Controls Bar: Nav + Rotate + Fullscreen + Audio (Device-Specific) */}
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
          <RustButton variant="secondary" size="sm" onClick={rotateScreen}>
            <RotateCw className="w-4 h-4" />
            Rotate{rotation > 0 ? ` ${rotation}°` : ''}
          </RustButton>

          <RustButton variant="secondary" size="sm" onClick={() => setMuted((m) => !m)}>
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            {muted ? 'Muted' : 'Audio'}
          </RustButton>

          <RustButton variant="primary" size="sm" onClick={() => void enterFullscreenMode()}>
            <Maximize2 className="w-4 h-4" />
            Fullscreen
          </RustButton>

          {selfRole === 'pc' && (
            <RustButton variant="secondary" size="sm" onClick={() => setFloating((f) => !f)}>
              {floating ? <Minimize2 className="w-4 h-4" /> : <PictureInPicture2 className="w-4 h-4" />}
              {floating ? 'Dock' : 'Float'}
            </RustButton>
          )}

          {streaming && (
            <RustButton variant="danger" size="sm" onClick={stopMirror}>
              <StopCircle className="w-4 h-4" />
              Stop
            </RustButton>
          )}
        </div>
      </div>

      {/* True Fullscreen Interactive Overlay (works on Mobile Safari, Android Chrome, iFrames & Desktop) */}
      {isFullscreen && (
        <div className="fixed inset-0 z-[80] bg-black text-white flex flex-col items-center justify-center overflow-hidden select-none">
          {/* Interactive Rotatable Stream Canvas */}
          <div
            onClick={(e) => {
              handleTap(e);
              setHudVisible((v) => !v);
            }}
            className="relative w-full h-full flex items-center justify-center overflow-hidden cursor-pointer"
          >
            <div
              style={{
                width: isSideways ? '100dvh' : '100vw',
                height: isSideways ? '100vw' : '100dvh',
                transform: `rotate(${rotation}deg)`,
                transition: 'transform 260ms cubic-bezier(0.16, 1, 0.3, 1)',
              }}
              className="flex items-center justify-center shrink-0"
            >
              <video
                ref={fullVideoRef}
                autoPlay
                playsInline
                muted={muted || streaming}
                className={`w-full h-full ${
                  fillMode === 'cover' ? 'object-cover' : 'object-contain'
                } bg-black ${active ? 'block' : 'hidden'}`}
              />
              {!active && (
                <div className="flex flex-col items-center gap-3 text-center px-6">
                  <Radio className="w-9 h-9 text-zinc-500" />
                  <p className="text-sm text-zinc-400">Waiting for live screen stream...</p>
                  <RustButton
                    variant="primary"
                    size="md"
                    onClick={(e) => {
                      e.stopPropagation();
                      void startScreenShare();
                    }}
                  >
                    Start Share
                  </RustButton>
                </div>
              )}
            </div>

            {tapDot && (
              <span
                style={{ left: `${tapDot.x}%`, top: `${tapDot.y}%` }}
                className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 w-10 h-10 rounded-full border-2 border-[#EA580C] bg-[#EA580C]/20"
              />
            )}
          </div>

          {/* Top Fullscreen HUD Toolbar */}
          <div
            className={`fixed top-0 inset-x-0 z-[85] px-4 pt-[calc(0.75rem+env(safe-area-inset-top))] pb-3 bg-gradient-to-b from-black/80 via-black/45 to-transparent flex items-center justify-between gap-2 transition-opacity duration-200 ${
              hudVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
            }`}
          >
            <button
              type="button"
              onClick={exitFullscreenMode}
              className="h-10 px-3.5 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-md text-xs font-semibold text-white flex items-center gap-1.5"
            >
              <Minimize2 className="w-4 h-4" />
              Exit
            </button>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={rotateScreen}
                aria-label="Rotate screen"
                className="h-10 px-3.5 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-md text-xs font-semibold text-white flex items-center gap-1.5"
              >
                <RotateCw className="w-4 h-4" />
                <span className="font-mono">{rotation}°</span>
              </button>

              <button
                type="button"
                onClick={() => setFillMode((f) => (f === 'contain' ? 'cover' : 'contain'))}
                aria-label="Toggle fit or fill"
                className="w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-md text-white flex items-center justify-center"
              >
                {fillMode === 'contain' ? (
                  <Expand className="w-4 h-4" />
                ) : (
                  <Shrink className="w-4 h-4" />
                )}
              </button>

              <button
                type="button"
                onClick={() => setMuted((m) => !m)}
                aria-label={muted ? 'Unmute' : 'Mute'}
                className="w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-md text-white flex items-center justify-center"
              >
                {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>

              {streaming && (
                <button
                  type="button"
                  onClick={() => {
                    stopMirror();
                    exitFullscreenMode();
                  }}
                  aria-label="Stop sharing"
                  className="h-10 px-3.5 rounded-full bg-[#DC2626] hover:bg-[#EF4444] text-xs font-semibold text-white flex items-center gap-1.5"
                >
                  <StopCircle className="w-4 h-4" />
                  Stop
                </button>
              )}
            </div>
          </div>

          {/* Bottom Floating Nav Controls Pill */}
          <div
            className={`fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-[85] px-2.5 py-1.5 rounded-full bg-black/70 backdrop-blur-xl ring-1 ring-white/15 flex items-center gap-2 transition-opacity duration-200 ${
              hudVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
            }`}
          >
            <button
              type="button"
              onClick={() => sendNav('back')}
              aria-label="Back"
              className="w-11 h-9 rounded-full hover:bg-white/15 text-white flex items-center justify-center"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => sendNav('home')}
              aria-label="Home"
              className="w-11 h-9 rounded-full hover:bg-white/15 text-white flex items-center justify-center"
            >
              <Circle className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => sendNav('recents')}
              aria-label="Recents"
              className="w-11 h-9 rounded-full hover:bg-white/15 text-white flex items-center justify-center"
            >
              <Square className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Draggable Floating External Phone Bezel Window (Desktop Only) */}
      {floating && selfRole === 'pc' && (
        <div
          style={{ left: floatPos.x, top: floatPos.y }}
          className="fixed z-50 w-[290px] rounded-[28px] bg-[#0E0E12] border border-white/[0.12] shadow-[0_24px_70px_rgba(0,0,0,0.85)] overflow-hidden select-none"
        >
          <div
            onPointerDown={handleDragStart}
            onPointerMove={handleDragMove}
            onPointerUp={handleDragEnd}
            className="h-10 px-3.5 bg-[#15151B] border-b border-white/[0.06] flex items-center justify-between cursor-grab active:cursor-grabbing"
          >
            <div className="flex items-center gap-2 text-xs font-medium text-zinc-200">
              <GripHorizontal className="w-4 h-4 text-zinc-500" />
              <span>Mirror</span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={rotateScreen}
                aria-label="Rotate"
                className="w-7 h-7 rounded-lg hover:bg-white/[0.08] text-zinc-300 hover:text-white flex items-center justify-center"
              >
                <RotateCw className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void popOutVideo()}
                aria-label="Pop out PiP"
                className="w-7 h-7 rounded-lg hover:bg-white/[0.08] text-zinc-300 hover:text-white flex items-center justify-center"
              >
                <PictureInPicture2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setFloating(false)}
                aria-label="Close floating window"
                className="w-7 h-7 rounded-lg hover:bg-white/[0.08] text-zinc-300 hover:text-white flex items-center justify-center"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div
            onClick={handleTap}
            className="relative w-full aspect-[9/16] max-h-[460px] bg-black flex items-center justify-center cursor-pointer overflow-hidden"
          >
            <video
              ref={floatVideoRef}
              autoPlay
              playsInline
              muted={muted || streaming}
              style={{ transform: `rotate(${rotation}deg)` }}
              className={`w-full h-full object-contain transition-transform ${active ? 'block' : 'hidden'}`}
            />
            {!active && (
              <div className="px-5 text-center space-y-3">
                <RustButton variant="primary" size="sm" onClick={() => void startScreenShare()}>
                  Start Share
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
