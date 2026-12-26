import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  Circle,
  Expand,
  Eye,
  EyeOff,
  GripHorizontal,
  Maximize2,
  Minimize2,
  MonitorSmartphone,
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
import { LiquidSwitch } from '../components/LiquidSwitch';
import { VerticalControlPill } from '../components/VerticalControlPill';
import { useBackHandler } from '../hooks/useBackStack';
import {
  hasAndroidPermissionBridge,
  isAndroidAccessibilityEnabled,
  openAndroidAccessibilitySettings,
  openAndroidAppInfoSettings,
} from '../lib/nativePermissions';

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
    sendSwipe,
    sendScroll,
    sendNav,
  } = useMirrorStream();

  const [floating, setFloating] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hudVisible, setHudVisible] = useState(true);
  const [volumeOpen, setVolumeOpen] = useState(false);
  const [floatPos, setFloatPos] = useState({ x: 40, y: 84 });
  const [a11yEnabled, setA11yEnabled] = useState(() => isAndroidAccessibilityEnabled());
  const [a11yGuideOpen, setA11yGuideOpen] = useState(false);

  useEffect(() => {
    if (selfRole !== 'mobile' || !hasAndroidPermissionBridge()) return;
    const refresh = () => setA11yEnabled(isAndroidAccessibilityEnabled());
    window.addEventListener('ad-rusty-permissions-changed', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.removeEventListener('ad-rusty-permissions-changed', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [selfRole]);

  const mainVideoElRef = useRef<HTMLVideoElement | null>(null);
  const mainImgElRef = useRef<HTMLImageElement | null>(null);
  const volumePopoverRef = useRef<HTMLDivElement | null>(null);
  const dragOriginRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const lastTapRef = useRef<{ ts: number; x: number; y: number }>({ ts: 0, x: 0, y: 0 });
  const touchScrollRef = useRef<number | null>(null);
  const pointerSwipeRef = useRef<{
    clientX: number;
    clientY: number;
    xRatio: number;
    yRatio: number;
    time: number;
    swiped: boolean;
  } | null>(null);

  const liveImgSrc = mjpegStreamUrl || remoteFrameUrl;
  const pairedPhonePeer = (session.state?.peers ?? []).find((p) => p.role === 'mobile');

  const openPopoutPhoneFrame = useCallback(async () => {
    const isDesktopNative =
      typeof window !== 'undefined' &&
      (new URLSearchParams(window.location.search).get('native_app') === 'desktop' ||
        '__TAURI_INTERNALS__' in window ||
        '__TAURI__' in window ||
        sessionStorage.getItem('ad_rusty_native_desktop_v1') === '1');
    if (isDesktopNative && session.roomId) {
      try {
        const res = await fetch(`${session.serverOrigin || ''}/api/window/mirror-frame`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'open',
            roomId: session.roomId,
            token: session.token || '',
            brand: pairedPhonePeer?.deviceBrand || '',
            name: pairedPhonePeer?.name || 'Phone',
          }),
        });
        if (res.ok) return;
      } catch {
        // Fallback to in-app floating frame
      }
    }
    setFloating((f) => !f);
  }, [pairedPhonePeer?.deviceBrand, pairedPhonePeer?.name, session.roomId, session.serverOrigin, session.token]);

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
  ): { xRatio: number; yRatio: number; inside: boolean } => {
    const rect = container.getBoundingClientRect();
    let contentLeft = rect.left;
    let contentTop = rect.top;
    let contentW = rect.width;
    let contentH = rect.height;

    if (fillMode === 'contain') {
      const img = container.querySelector('img') as HTMLImageElement | null;
      const vid = container.querySelector('video') as HTMLVideoElement | null;
      let natW = 0;
      let natH = 0;
      if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
        natW = img.naturalWidth;
        natH = img.naturalHeight;
      } else if (vid && vid.videoWidth > 0 && vid.videoHeight > 0) {
        natW = vid.videoWidth;
        natH = vid.videoHeight;
      }
      if (natW > 0 && natH > 0) {
        const effW = rotation === 90 || rotation === 270 ? natH : natW;
        const effH = rotation === 90 || rotation === 270 ? natW : natH;
        const mediaRatio = effW / effH;
        const boxRatio = rect.width / Math.max(1, rect.height);
        if (mediaRatio > boxRatio) {
          contentH = rect.width / mediaRatio;
          contentTop = rect.top + (rect.height - contentH) / 2;
        } else {
          contentW = rect.height * mediaRatio;
          contentLeft = rect.left + (rect.width - contentW) / 2;
        }
      }
    }

    let rx = (clientX - contentLeft) / Math.max(1, contentW);
    let ry = (clientY - contentTop) / Math.max(1, contentH);
    const inside = rx >= -0.02 && rx <= 1.02 && ry >= -0.02 && ry <= 1.02;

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
      inside,
    };
  };

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!active || e.button !== 0) return;
    if (selfRole === 'mobile' && !interactiveControl) return;
    const pt = computeNormalizedCoords(e.clientX, e.clientY, e.currentTarget);
    if (!pt.inside) return;
    pointerSwipeRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      xRatio: pt.xRatio,
      yRatio: pt.yRatio,
      time: Date.now(),
      swiped: false,
    };
  };

  const handleStagePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = pointerSwipeRef.current;
    if (!start) return;
    const dist = Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY);
    if (dist >= 12) {
      start.swiped = true;
      const endPt = computeNormalizedCoords(e.clientX, e.clientY, e.currentTarget);
      const elapsed = Math.max(50, Math.min(700, Date.now() - start.time));
      sendSwipe(start.xRatio, start.yRatio, endPt.xRatio, endPt.yRatio, elapsed);
      window.setTimeout(() => {
        pointerSwipeRef.current = null;
      }, 40);
    } else {
      pointerSwipeRef.current = null;
    }
  };

  const handleStageClick = (e: React.MouseEvent<HTMLDivElement>, inFullscreen = false) => {
    if (!active) return;
    if (pointerSwipeRef.current?.swiped) {
      pointerSwipeRef.current = null;
      return;
    }

    if (selfRole === 'mobile' && !interactiveControl) {
      if (inFullscreen) setHudVisible((v) => !v);
      return;
    }

    const pt = computeNormalizedCoords(e.clientX, e.clientY, e.currentTarget);
    if (!pt.inside) return;
    const now = Date.now();
    const isDouble =
      now - lastTapRef.current.ts < 300 &&
      Math.hypot(pt.xRatio - lastTapRef.current.x, pt.yRatio - lastTapRef.current.y) < 0.05;
    lastTapRef.current = { ts: now, x: pt.xRatio, y: pt.yRatio };

    sendAbsoluteClick(pt.xRatio, pt.yRatio, isDouble ? 'double' : 'left');
  };

  const handleStageContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!active || !interactiveControl) return;
    e.preventDefault();
    const pt = computeNormalizedCoords(e.clientX, e.clientY, e.currentTarget);
    if (!pt.inside) return;
    sendAbsoluteClick(pt.xRatio, pt.yRatio, 'right');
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
    if ((e.target as HTMLElement).closest('button')) return;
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
        onPointerDown={handleStagePointerDown}
        onPointerUp={handleStagePointerUp}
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
          {active && liveImgSrc ? (
            <img
              ref={mainImgElRef}
              src={liveImgSrc}
              alt="Live phone screen"
              draggable={false}
              className={`w-full h-full ${
                fillMode === 'cover' ? 'object-cover' : 'object-contain'
              } bg-black select-none`}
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
            <div className="w-11 h-11 rounded-2xl bg-white/[0.06] border border-white/10 text-zinc-200 flex items-center justify-center">
              <MonitorSmartphone className="w-5 h-5" />
            </div>
            <div className="space-y-1 max-w-sm">
              <p className="text-sm font-semibold text-zinc-100">Phone is sharing screen</p>
              <p className="text-xs text-zinc-400">Accept to view and control your phone live on this PC</p>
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
            <MonitorSmartphone className="w-8 h-8 text-zinc-400" strokeWidth={1.6} />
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
            {selfRole === 'mobile' && hasAndroidPermissionBridge() && (
              <label className="inline-flex items-center gap-2.5 px-3 py-1.5 rounded-xl bg-white/[0.06] border border-white/10 text-xs text-zinc-300 cursor-pointer">
                <span>Include phone audio (muted by default)</span>
                <LiquidSwitch
                  checked={shareAudioOnCast}
                  onChange={setShareAudioOnCast}
                  size="sm"
                  label="Include phone audio during screen share"
                />
              </label>
            )}
          </div>
        )}

      </div>

      {/* Android 13/14/15 Restricted Settings Unlock Guide — Compact Collapsible Accordion */}
      {selfRole === 'mobile' && hasAndroidPermissionBridge() && !a11yEnabled && (
        <div className="surface-card rounded-[16px] p-3.5 border border-[var(--border-hairline)] space-y-2.5">
          <button
            type="button"
            onClick={() => setA11yGuideOpen((v) => !v)}
            aria-expanded={a11yGuideOpen}
            className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
          >
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[var(--text-primary)]">
                Enable PC Touch &amp; Swipe Control
              </p>
              <p className="text-[11px] text-[var(--text-muted)]">
                Android 13+ restricted setting steps
              </p>
            </div>
            <ChevronDown
              className={`w-4 h-4 text-[var(--text-muted)] shrink-0 transition-transform duration-200 ${
                a11yGuideOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {a11yGuideOpen && (
            <ol className="text-[11px] text-[var(--text-muted)] space-y-1.5 pl-4 list-decimal leading-relaxed pt-0.5 border-t border-[var(--border-hairline)]">
              <li>
                Tap <span className="text-[var(--text-primary)] font-medium">1. Remote Control</span> below and tap <span className="text-[var(--text-primary)] font-medium">AD Rusty Remote Control</span> once (if blocked, tap OK).
              </li>
              <li>
                Tap <span className="text-[var(--text-primary)] font-medium">2. App Info (⋮)</span> below.
              </li>
              <li>
                Tap <span className="text-[var(--text-primary)] font-medium">⋮ (top-right)</span> → <span className="text-[var(--text-primary)] font-medium">Allow restricted settings</span> and confirm with your lock screen.
              </li>
              <li>
                Return to <span className="text-[var(--text-primary)] font-medium">1. Remote Control</span> and turn on <span className="text-[var(--text-primary)] font-medium">AD Rusty Remote Control</span>.
              </li>
            </ol>
          )}

          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <button
              type="button"
              onClick={openAndroidAccessibilitySettings}
              className="px-2.5 py-1 rounded-lg bg-[var(--bg-active-row)] hover:brightness-110 text-[11px] font-medium text-[var(--text-primary)] transition-all cursor-pointer"
            >
              1. Remote Control
            </button>
            <button
              type="button"
              onClick={openAndroidAppInfoSettings}
              className="px-2.5 py-1 rounded-lg bg-[var(--bg-subtle)] hover:brightness-110 text-[11px] font-medium text-[var(--text-primary)] transition-all cursor-pointer"
            >
              2. App Info (⋮)
            </button>
          </div>
        </div>
      )}

      {/* Live Stream Controls Bar — hidden until an active mirror stream is running */}
      {active && (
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
                    tone={!muted && volumePct > 0 ? 'accent' : 'neutral'}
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

        {/* Right: Quality/FPS Preset + Neutral Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-0.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
            {(
              [
                { id: 'smooth', label: '60fps' },
                { id: 'balanced', label: 'HD' },
                { id: 'crisp', label: 'Crisp' },
              ] as const
            ).map((opt) => {
              const selected = mirrorQuality === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setMirrorQuality(opt.id)}
                  className={`h-8 px-2.5 rounded-[9px] text-[11px] transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[var(--text-primary)]/[0.13] text-[var(--text-primary)] font-semibold'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] font-medium'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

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
            <RustButton variant="secondary" size="sm" onClick={() => void openPopoutPhoneFrame()}>
              {floating ? <Minimize2 className="w-3.5 h-3.5" /> : <PictureInPicture2 className="w-3.5 h-3.5" />}
              {floating ? 'Dock' : 'Phone Frame'}
            </RustButton>
          )}

          <RustButton variant="danger" size="sm" onClick={stopMirror}>
            <StopCircle className="w-3.5 h-3.5" />
            Stop
          </RustButton>
        </div>
      </div>
      )}

      {/* True Fullscreen Interactive Overlay */}
      {isFullscreen && (
        <div className="fixed inset-0 z-[80] bg-black text-white flex flex-col items-center justify-center overflow-hidden select-none">
          <div
            onPointerDown={handleStagePointerDown}
            onPointerUp={handleStagePointerUp}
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
              {active && liveImgSrc ? (
                <img
                  src={liveImgSrc}
                  alt="Live phone screen"
                  draggable={false}
                  className={`w-full h-full ${
                    fillMode === 'cover' ? 'object-cover' : 'object-contain'
                  } bg-black select-none`}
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
            <div
              onPointerDown={(e) => e.stopPropagation()}
              className="flex items-center gap-1"
            >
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
                onClick={() => void openPopoutPhoneFrame()}
                aria-label="Open external Phone Frame"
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
            onPointerDown={handleStagePointerDown}
            onPointerUp={handleStagePointerUp}
            onClick={(e) => handleStageClick(e, false)}
            onWheel={handleStageWheel}
            className="relative w-full aspect-[9/16] max-h-[460px] bg-black flex items-center justify-center cursor-pointer overflow-hidden touch-none"
          >
            {active && liveImgSrc ? (
              <img
                src={liveImgSrc}
                alt="Live phone screen"
                draggable={false}
                style={{ transform: `rotate(${rotation}deg)` }}
                className="w-full h-full object-contain transition-transform bg-black select-none"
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
