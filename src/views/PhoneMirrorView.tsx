import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Circle,
  Expand,
  Eye,
  EyeOff,
  GripHorizontal,
  Maximize2,
  Minimize2,
  MousePointerClick,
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
import { useMirrorStream } from '../hooks/useMirrorStream';
import { RustButton } from '../components/RustButton';
import { VerticalControlPill } from '../components/VerticalControlPill';
import { useBackHandler } from '../hooks/useBackStack';

interface PhoneMirrorViewProps {
  session: RustySessionApi;
  selfRole: PeerRole;
}

export const PhoneMirrorView: React.FC<PhoneMirrorViewProps> = ({ session, selfRole }) => {
  const {
    streaming,
    receiving,
    active,
    incomingShareRequest,
    remoteFrameUrl,
    muted,
    volume,
    rotation,
    fillMode,
    interactiveControl,
    tapDot,
    setMuted,
    setVolume,
    rotateScreen,
    setFillMode,
    setInteractiveControl,
    attachVideo,
    startScreenShare,
    stopMirror,
    acceptIncomingShare,
    declineIncomingShare,
    sendAbsoluteClick,
    sendAbsoluteMove,
    sendScroll,
    sendNav,
  } = useMirrorStream();

  const [floating, setFloating] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hudVisible, setHudVisible] = useState(true);
  const [volumeOpen, setVolumeOpen] = useState(false);
  const [floatPos, setFloatPos] = useState({ x: 40, y: 84 });

  const mainVideoElRef = useRef<HTMLVideoElement | null>(null);
  const volumePopoverRef = useRef<HTMLDivElement | null>(null);
  const dragOriginRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const lastTapRef = useRef<{ ts: number; x: number; y: number }>({ ts: 0, x: 0, y: 0 });
  const touchScrollRef = useRef<number | null>(null);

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
    if (!volumeOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (volumePopoverRef.current && !volumePopoverRef.current.contains(e.target as Node)) {
        setVolumeOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [volumeOpen]);

  useEffect(() => {
    if (!isFullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') exitFullscreenMode();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isFullscreen, exitFullscreenMode]);

  const enterFullscreenMode = async () => {
    setIsFullscreen(true);
    setHudVisible(true);
    try {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      // Pseudo-fullscreen overlay still works seamlessly
    }
  };

  const computeNormalizedCoords = (
    clientX: number,
    clientY: number,
    container: HTMLDivElement
  ): { xRatio: number; yRatio: number } => {
    const rect = container.getBoundingClientRect();
    let rx = (clientX - rect.left) / Math.max(1, rect.width);
    let ry = (clientY - rect.top) / Math.max(1, rect.height);
    if (rotation === 90) {
      const nx = ry;
      const ny = 1 - rx;
      rx = nx;
      ry = ny;
    } else if (rotation === 180) {
      rx = 1 - rx;
      ry = 1 - ry;
    } else if (rotation === 270) {
      const nx = 1 - ry;
      const ny = rx;
      rx = nx;
      ry = ny;
    }
    return {
      xRatio: Math.max(0, Math.min(1, rx)),
      yRatio: Math.max(0, Math.min(1, ry)),
    };
  };

  const handleStageClick = (e: React.MouseEvent<HTMLDivElement>, inFullscreen = false) => {
    if (!active) return;

    if (selfRole === 'mobile' && !interactiveControl) {
      if (inFullscreen) setHudVisible((v) => !v);
      return;
    }

    const { xRatio, yRatio } = computeNormalizedCoords(e.clientX, e.clientY, e.currentTarget);
    const now = Date.now();
    const isDouble =
      now - lastTapRef.current.ts < 300 &&
      Math.hypot(xRatio - lastTapRef.current.x, yRatio - lastTapRef.current.y) < 0.05;
    lastTapRef.current = { ts: now, x: xRatio, y: yRatio };

    sendAbsoluteClick(xRatio, yRatio, isDouble ? 'double' : 'left');
  };

  const handleStageContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!active || !interactiveControl) return;
    e.preventDefault();
    const { xRatio, yRatio } = computeNormalizedCoords(e.clientX, e.clientY, e.currentTarget);
    sendAbsoluteClick(xRatio, yRatio, 'right');
  };

  const handleStageWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!active || !interactiveControl) return;
    const delta = e.deltaY > 0 ? -120 : 120;
    sendScroll(delta);
  };

  const handleStageTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!active || !interactiveControl) return;
    if (e.touches.length === 2) {
      touchScrollRef.current = (e.touches[0].clientY + e.touches[1].clientY) / 2;
    } else if (e.touches.length === 1) {
      const { xRatio, yRatio } = computeNormalizedCoords(
        e.touches[0].clientX,
        e.touches[0].clientY,
        e.currentTarget
      );
      sendAbsoluteMove(xRatio, yRatio);
    }
  };

  const handleStageTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!active || !interactiveControl) return;
    if (e.touches.length === 2 && touchScrollRef.current !== null) {
      const avgY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
      const dy = avgY - touchScrollRef.current;
      if (Math.abs(dy) >= 14) {
        touchScrollRef.current = avgY;
        sendScroll(dy > 0 ? 120 : -120);
      }
    }
  };

  const handleStageTouchEnd = () => {
    touchScrollRef.current = null;
  };

  const popOutVideo = async () => {
    const v = mainVideoElRef.current;
    if (v && typeof v.requestPictureInPicture === 'function' && active) {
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

  const isSideways = rotation === 90 || rotation === 270;
  const showAndroidNavControls = selfRole === 'pc' && receiving;
  const volumePct = Math.round(volume * 100);

  return (
    <div className="max-w-4xl mx-auto space-y-4 select-none">
      {/* Main Interactive Mirror Stage (video wrapper is absolute inset-0 so idle state is ALWAYS dead-center) */}
      <div
        onClick={(e) => handleStageClick(e, false)}
        onContextMenu={handleStageContextMenu}
        onWheel={handleStageWheel}
        onTouchStart={handleStageTouchStart}
        onTouchMove={handleStageTouchMove}
        onTouchEnd={handleStageTouchEnd}
        className="relative w-full min-h-[260px] sm:aspect-video rounded-[20px] surface-card overflow-hidden flex items-center justify-center cursor-pointer bg-[#0B0C10] touch-none"
      >
        <div
          style={{
            transform: `rotate(${rotation}deg)`,
            transition: 'transform 260ms cubic-bezier(0.16, 1, 0.3, 1)',
          }}
          className="absolute inset-0 flex items-center justify-center"
        >
          {active && remoteFrameUrl ? (
            <img
              src={remoteFrameUrl}
              alt="Live phone screen"
              className={`w-full h-full ${
                fillMode === 'cover' ? 'object-cover' : 'object-contain'
              } bg-black`}
            />
          ) : (
            <video
              ref={(el) => {
                mainVideoElRef.current = el;
                attachVideo(el);
              }}
              autoPlay
              playsInline
              muted={muted || streaming}
              className={`w-full h-full ${
                fillMode === 'cover' ? 'object-cover' : 'object-contain'
              } bg-black ${active ? 'block' : 'hidden'}`}
            />
          )}
        </div>

        {/* Live Status + Neutral Quick Overlays */}
        {active && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute top-3 inset-x-3 z-20 flex items-center justify-between gap-2 pointer-events-none"
          >
            <span className="h-8 px-2.5 rounded-xl bg-black/65 backdrop-blur-md text-white text-[11px] font-medium flex items-center gap-1.5 pointer-events-auto">
              <span className="w-2 h-2 rounded-full bg-emerald-400" />
              {streaming ? 'Sharing Screen' : selfRole === 'mobile' ? 'PC Screen Live' : 'Phone Live'}
            </span>

            <div className="flex items-center gap-1.5 pointer-events-auto">
              {selfRole === 'mobile' && (
                <button
                  type="button"
                  onClick={() => rotateScreen(false)}
                  aria-label="Rotate screen"
                  title={`Rotate (${rotation}°)`}
                  className="h-9 px-3 rounded-xl bg-black/65 hover:bg-black/85 backdrop-blur-md text-white text-xs font-medium flex items-center gap-1.5 transition-colors"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  <span className="font-mono text-[11px]">{rotation}°</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void enterFullscreenMode()}
                aria-label="Enter fullscreen"
                className="w-9 h-9 rounded-xl bg-black/65 hover:bg-black/85 backdrop-blur-md text-white flex items-center justify-center transition-colors"
              >
                <Maximize2 className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Incoming Phone Screen Share Accept / Decline Prompt */}
        {!active && incomingShareRequest && selfRole === 'pc' && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative z-10 w-full flex flex-col items-center justify-center gap-4 px-6 py-8 text-center"
          >
            <div className="w-12 h-12 rounded-2xl bg-[#EA580C]/16 text-[#FF9442] flex items-center justify-center">
              <Radio className="w-6 h-6 animate-pulse" />
            </div>
            <div className="space-y-1 max-w-sm">
              <p className="text-sm font-semibold text-zinc-100">Phone is sharing screen</p>
              <p className="text-xs text-zinc-400">Accept to view your phone live on this PC</p>
            </div>
            <div className="flex items-center justify-center gap-2.5">
              <RustButton variant="primary" size="md" onClick={acceptIncomingShare}>
                Accept &amp; View
              </RustButton>
              <RustButton variant="secondary" size="md" onClick={declineIncomingShare}>
                Decline
              </RustButton>
            </div>
          </div>
        )}

        {/* Perfectly Centered Empty State (ONLY colored primary CTA on the entire screen) */}
        {!active && !incomingShareRequest && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative z-10 w-full flex flex-col items-center justify-center gap-4 px-6 py-8 text-center"
          >
            <Radio className="w-8 h-8 text-zinc-400" strokeWidth={1.6} />
            <div className="space-y-1 max-w-sm">
              <p className="text-sm font-semibold text-zinc-100">
                {selfRole === 'mobile'
                  ? 'Watch & Control Your PC Screen'
                  : 'Share PC Screen or Control Phone'}
              </p>
              <p className="text-xs text-zinc-400">
                {selfRole === 'mobile'
                  ? 'Start sharing from PC or cast your phone over local Wi-Fi'
                  : 'Cast your screen with audio over local Wi-Fi'}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <RustButton variant="primary" size="md" onClick={() => void startScreenShare()}>
                <Radio className="w-4 h-4" />
                Start Live Share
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
            className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-1/2 w-9 h-9 rounded-full border-2 border-[#EA580C] bg-[#EA580C]/20"
          />
        )}
      </div>

      {/* Role-Smart Neutral Controls Bar with Apple Control Center–style Vertical Volume Pill Popover */}
      <div className="surface-card rounded-[16px] p-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 flex-wrap">
          {selfRole === 'mobile' && (
            <button
              type="button"
              onClick={() => setInteractiveControl((v) => !v)}
              className={`h-9 px-3 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors bg-[var(--bg-subtle)] ${
                interactiveControl ? 'text-[#EA580C]' : 'text-[var(--text-secondary)]'
              }`}
            >
              <MousePointerClick className="w-3.5 h-3.5" />
              {interactiveControl ? 'Touch Control' : 'View Only'}
            </button>
          )}

          {showAndroidNavControls && (
            <div className="flex items-center gap-1.5">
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
          )}

          {/* Apple-Style Vertical OS Volume Pill Trigger + Popover */}
          {!streaming && (
            <div ref={volumePopoverRef} className="relative">
              <RustButton
                variant="secondary"
                size="sm"
                onClick={() => setVolumeOpen((v) => !v)}
                aria-label="Stream volume"
              >
                {muted || volumePct === 0 ? (
                  <VolumeX className="w-3.5 h-3.5 text-[#EA580C]" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5" />
                )}
                <span className="tabular-nums">{muted ? 'Muted' : `${volumePct}%`}</span>
              </RustButton>

              {volumeOpen && (
                <div className="absolute bottom-12 left-0 z-40 p-2 rounded-[22px] surface-elevated shadow-2xl border border-[var(--border-subtle)] animate-backdrop">
                  <VerticalControlPill
                    value={volumePct}
                    muted={muted}
                    onChange={(val) => {
                      if (muted && val > 0) setMuted(false);
                      setVolume(val / 100);
                    }}
                    onIconClick={() => setMuted((m) => !m)}
                    icon={
                      muted || volumePct === 0 ? (
                        <VolumeX className="w-[18px] h-[18px]" strokeWidth={2} />
                      ) : (
                        <Volume2 className="w-[18px] h-[18px]" strokeWidth={2} />
                      )
                    }
                    label="Stream Volume"
                    heightClass="h-44"
                  />
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right: Neutral Secondary Controls (Zero extra orange buttons!) */}
        <div className="flex flex-wrap items-center gap-2">
          <RustButton variant="secondary" size="sm" onClick={() => rotateScreen(false)}>
            <RotateCw className="w-3.5 h-3.5" />
            {rotation > 0 ? `${rotation}°` : 'Rotate'}
          </RustButton>

          <RustButton
            variant="secondary"
            size="sm"
            onClick={() => setFillMode((f) => (f === 'contain' ? 'cover' : 'contain'))}
          >
            {fillMode === 'contain' ? <Expand className="w-3.5 h-3.5" /> : <Shrink className="w-3.5 h-3.5" />}
            {fillMode === 'contain' ? 'Fill' : 'Fit'}
          </RustButton>

          <RustButton variant="secondary" size="sm" onClick={() => void enterFullscreenMode()}>
            <Maximize2 className="w-3.5 h-3.5" />
            Fullscreen
          </RustButton>

          {selfRole === 'pc' && (
            <RustButton variant="secondary" size="sm" onClick={() => setFloating((f) => !f)}>
              {floating ? <Minimize2 className="w-3.5 h-3.5" /> : <PictureInPicture2 className="w-3.5 h-3.5" />}
              {floating ? 'Dock' : 'Float'}
            </RustButton>
          )}

          {active && (
            <RustButton variant="danger" size="sm" onClick={stopMirror}>
              <StopCircle className="w-3.5 h-3.5" />
              Stop
            </RustButton>
          )}
        </div>
      </div>

      {/* True Fullscreen Interactive Overlay */}
      {isFullscreen && (
        <div className="fixed inset-0 z-[80] bg-black text-white flex flex-col items-center justify-center overflow-hidden select-none">
          <div
            onClick={(e) => handleStageClick(e, true)}
            onContextMenu={handleStageContextMenu}
            onWheel={handleStageWheel}
            onTouchStart={handleStageTouchStart}
            onTouchMove={handleStageTouchMove}
            onTouchEnd={handleStageTouchEnd}
            className="relative w-full h-full flex items-center justify-center overflow-hidden cursor-pointer touch-none"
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
              {active && remoteFrameUrl ? (
                <img
                  src={remoteFrameUrl}
                  alt="Live phone screen"
                  className={`w-full h-full ${
                    fillMode === 'cover' ? 'object-cover' : 'object-contain'
                  } bg-black`}
                />
              ) : (
                <video
                  ref={attachVideo}
                  autoPlay
                  playsInline
                  muted={muted || streaming}
                  className={`w-full h-full ${
                    fillMode === 'cover' ? 'object-cover' : 'object-contain'
                  } bg-black ${active ? 'block' : 'hidden'}`}
                />
              )}
              {!active && (
                <div className="flex flex-col items-center gap-3 text-center px-6">
                  <Radio className="w-9 h-9 text-zinc-500" />
                  <p className="text-sm text-zinc-400">Waiting for live screen stream</p>
                  <RustButton
                    variant="primary"
                    size="md"
                    onClick={(e) => {
                      e.stopPropagation();
                      void startScreenShare();
                    }}
                  >
                    Start Live Share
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

          {/* Top Fullscreen HUD Toolbar — compact icon-only controls + hide toggle */}
          <div
            className={`fixed top-0 inset-x-0 z-[85] px-3 pt-[calc(0.65rem+env(safe-area-inset-top))] pb-2.5 bg-gradient-to-b from-black/80 via-black/40 to-transparent flex items-center justify-between gap-1.5 transition-opacity duration-200 ${
              hudVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
            }`}
          >
            <button
              type="button"
              onClick={exitFullscreenMode}
              aria-label="Exit fullscreen"
              className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-md text-white flex items-center justify-center shrink-0"
            >
              <Minimize2 className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-1.5">
              {selfRole === 'mobile' && (
                <button
                  type="button"
                  onClick={() => setInteractiveControl((v) => !v)}
                  aria-label={interactiveControl ? 'Control mode' : 'View mode'}
                  className={`w-9 h-9 rounded-full backdrop-blur-md flex items-center justify-center bg-white/15 hover:bg-white/25 ${
                    interactiveControl ? 'text-[#FF853D]' : 'text-white'
                  }`}
                >
                  <MousePointerClick className="w-4 h-4" />
                </button>
              )}

              {selfRole === 'mobile' && (
                <button
                  type="button"
                  onClick={() => rotateScreen(true)}
                  aria-label={`Rotate (${rotation}°)`}
                  className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-md text-white flex items-center justify-center"
                >
                  <RotateCw className="w-4 h-4" />
                </button>
              )}

              <button
                type="button"
                onClick={() => setFillMode((f) => (f === 'contain' ? 'cover' : 'contain'))}
                aria-label="Toggle fit or fill"
                className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-md text-white flex items-center justify-center"
              >
                {fillMode === 'contain' ? <Expand className="w-4 h-4" /> : <Shrink className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={() => setMuted((m) => !m)}
                aria-label={muted ? 'Unmute' : 'Mute'}
                className={`w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-md flex items-center justify-center ${
                  muted ? 'text-[#FF853D]' : 'text-white'
                }`}
              >
                {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={() => setHudVisible(false)}
                aria-label="Hide controls"
                className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-md text-white/85 flex items-center justify-center"
              >
                <EyeOff className="w-4 h-4" />
              </button>

              {active && (
                <button
                  type="button"
                  onClick={() => {
                    stopMirror();
                    exitFullscreenMode();
                  }}
                  aria-label="Stop sharing"
                  className="w-9 h-9 rounded-full bg-[#DC2626] hover:bg-[#EF4444] text-white flex items-center justify-center"
                >
                  <StopCircle className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {!hudVisible && (
            <button
              type="button"
              onClick={() => setHudVisible(true)}
              aria-label="Show mirror controls"
              className="fixed top-[calc(0.65rem+env(safe-area-inset-top))] right-3 z-[86] w-9 h-9 rounded-full bg-black/60 backdrop-blur-md text-white/85 flex items-center justify-center"
            >
              <Eye className="w-4 h-4" />
            </button>
          )}

          {showAndroidNavControls && (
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
          )}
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
                onClick={() => rotateScreen(false)}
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
            onClick={(e) => handleStageClick(e, false)}
            className="relative w-full aspect-[9/16] max-h-[460px] bg-black flex items-center justify-center cursor-pointer overflow-hidden"
          >
            {active && remoteFrameUrl ? (
              <img
                src={remoteFrameUrl}
                alt="Live phone screen"
                style={{ transform: `rotate(${rotation}deg)` }}
                className="w-full h-full object-contain transition-transform bg-black"
              />
            ) : (
              <video
                ref={attachVideo}
                autoPlay
                playsInline
                muted={muted || streaming}
                style={{ transform: `rotate(${rotation}deg)` }}
                className={`w-full h-full object-contain transition-transform ${active ? 'block' : 'hidden'}`}
              />
            )}
            {!active && (
              <div className="px-5 text-center space-y-3">
                <RustButton variant="primary" size="sm" onClick={() => void startScreenShare()}>
                  Start Live Share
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

          {showAndroidNavControls && (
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
          )}
        </div>
      )}
    </div>
  );
};
