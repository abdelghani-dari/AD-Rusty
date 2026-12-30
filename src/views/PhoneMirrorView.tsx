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
  MoreVertical,
  MousePointerClick,
  PictureInPicture2,
  Radio,
  RotateCw,
  Shrink,
  Square,
  StopCircle,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import type { PeerRole } from '../types/rusty';
import { useMirrorStream } from '../hooks/useMirrorStream';
import { RustButton } from '../components/RustButton';
import { LoadingButtonLabel } from '../components/CustomIcons';
import { ThemedIcon } from '../components/FluentIllustrations';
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
    incomingScreenRequest,
    outgoingShareRequestPending,
    remoteFrameUrl,
    mjpegStreamUrl,
    mirrorQuality,
    setMirrorQuality,
    muted,
    volume,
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
    requestPeerScreenShare,
    acceptPeerScreenRequest,
    declinePeerScreenRequest,
    sendAbsoluteClick,
    sendAbsoluteMove,
    sendSwipe,
    sendScroll,
    sendNav,
  } = useMirrorStream();

  const [floating, setFloating] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hudVisible, setHudVisible] = useState(true);
  const [stageMenuPos, setStageMenuPos] = useState<{ x: number; y: number } | null>(null);
  const [floatPos, setFloatPos] = useState({ x: 40, y: 84 });
  const [a11yEnabled, setA11yEnabled] = useState(() => isAndroidAccessibilityEnabled());
  const [a11yGuideOpen, setA11yGuideOpen] = useState(false);

  useBackHandler(Boolean(stageMenuPos), () => setStageMenuPos(null));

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
    if (selfRole === 'pc' && !receiving) return;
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

    if (selfRole === 'pc' && !receiving) return;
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

  const handleStageWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!active) return;
    if (selfRole === 'pc' && !receiving) return;
    if (selfRole === 'mobile' && !interactiveControl) return;
    e.preventDefault();
    const pt = computeNormalizedCoords(e.clientX, e.clientY, e.currentTarget);
    sendScroll(Math.round(e.deltaY), pt.xRatio, pt.yRatio);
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
    <div
      onClick={() => {
        if (stageMenuPos) setStageMenuPos(null);
      }}
      className="w-full h-full flex flex-col min-h-0 select-none"
    >
      {/* Main Interactive Mirror Stage — full available height, edge-to-edge */}
      <div
        onPointerDown={handleStagePointerDown}
        onPointerUp={handleStagePointerUp}
        onClick={(e) => {
          if (stageMenuPos) {
            setStageMenuPos(null);
            return;
          }
          handleStageClick(e, false);
        }}
        onContextMenu={(e) => {
          if (!active) return;
          e.preventDefault();
          e.stopPropagation();
          setStageMenuPos({
            x: Math.min(window.innerWidth - 228, Math.max(12, e.clientX)),
            y: Math.min(window.innerHeight - 280, Math.max(12, e.clientY)),
          });
        }}
        onWheel={handleStageWheel}
        onTouchStart={handleStageTouchStart}
        onTouchMove={handleStageTouchMove}
        onTouchEnd={handleStageTouchEnd}
        className={
          active
            ? 'relative flex-1 min-h-0 w-full rounded-[20px] overflow-hidden flex items-center justify-center cursor-pointer touch-none bg-[#0B0C10]'
            : 'relative w-full max-w-5xl mx-auto min-h-[56vh] px-6 py-12 flex flex-col items-center justify-center text-center bg-transparent'
        }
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

        {/* Top-Right Minimal Overlays: Pop Out (left of Fullscreen) -> Fullscreen -> Menu (far right) */}
        {active && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute top-3 right-3 z-20 flex items-center gap-1.5"
          >
            {selfRole === 'pc' && (
              <button
                type="button"
                onClick={() => void openPopoutPhoneFrame()}
                aria-label="Pop out phone window"
                className="w-9 h-9 rounded-xl bg-black/60 hover:bg-black/80 backdrop-blur-md text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <PictureInPicture2 className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => void enterFullscreenMode()}
              aria-label="Enter fullscreen"
              className="w-9 h-9 rounded-xl bg-black/60 hover:bg-black/80 backdrop-blur-md text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              <Maximize2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setStageMenuPos((prev) =>
                  prev
                    ? null
                    : {
                        x: Math.min(window.innerWidth - 228, Math.max(12, r.right - 216)),
                        y: Math.min(window.innerHeight - 280, r.bottom + 8),
                      }
                );
              }}
              aria-label="Mirror options"
              className="w-9 h-9 rounded-xl bg-black/60 hover:bg-black/80 backdrop-blur-md text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              <MoreVertical className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Incoming Screen Share Request Prompt */}
        {!active && incomingScreenRequest && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative z-10 w-full flex flex-col items-center justify-center gap-4 px-6 py-8 text-center"
          >
            <div className="w-11 h-11 rounded-2xl bg-white/[0.06] border border-white/10 text-zinc-200 flex items-center justify-center">
              <ThemedIcon kind="mirror" size={28} fallback={<MonitorSmartphone className="w-5 h-5" />} />
            </div>
            <div className="space-y-1 max-w-sm">
              <p className="text-sm font-semibold text-zinc-100">
                {incomingScreenRequest.senderRole === 'mobile'
                  ? 'Phone is requesting your PC screen'
                  : 'PC is requesting your phone screen'}
              </p>
              <p className="text-xs text-zinc-400">
                Accept to start sharing your screen live
              </p>
            </div>
            <div className="flex items-center justify-center gap-2.5">
              <RustButton variant="secondary" size="md" onClick={declinePeerScreenRequest}>
                Decline
              </RustButton>
              <RustButton variant="primary" size="md" onClick={() => void acceptPeerScreenRequest()}>
                Accept &amp; Share
              </RustButton>
            </div>
          </div>
        )}

        {/* Perfectly Centered Empty State — exact same placement & style as Files & Gallery */}
        {!active && !incomingScreenRequest && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative z-10 w-full flex flex-col items-center justify-center gap-4 text-center"
          >
            <div className="w-14 h-14 rounded-[18px] bg-white/[0.04] flex items-center justify-center text-[var(--text-primary)]">
              <ThemedIcon kind="mirror" size={34} fallback={<MonitorSmartphone className="w-6 h-6" strokeWidth={1.7} />} />
            </div>
            <div className="space-y-1 max-w-sm">
              <p className="text-sm font-semibold text-zinc-100">
                {selfRole === 'pc' ? 'PC & Phone Screen Mirror' : 'Phone & PC Screen Mirror'}
              </p>
              <p className="text-xs text-zinc-400">
                Share your screen instantly or request the other device
              </p>
            </div>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5 w-full max-w-xs sm:max-w-none">
              <RustButton
                variant="secondary"
                size="md"
                onClick={requestPeerScreenShare}
                disabled={outgoingShareRequestPending}
              >
                <LoadingButtonLabel loading={outgoingShareRequestPending} spinnerSize={16}>
                  {selfRole === 'pc' ? 'Request Phone Screen' : 'Request PC Screen'}
                </LoadingButtonLabel>
              </RustButton>
              <RustButton variant="primary" size="md" onClick={() => void startScreenShare()}>
                {selfRole === 'pc' ? 'Share PC Screen' : 'Share Phone Screen'}
              </RustButton>
            </div>
          </div>
        )}

      </div>

      {/* Right-Click / Options Popover Menu */}
      {active && stageMenuPos && (
        <div
          onClick={(e) => e.stopPropagation()}
          style={{ left: stageMenuPos.x, top: stageMenuPos.y }}
          className="fixed z-[75] w-56 rounded-2xl surface-elevated border border-[var(--border-subtle)] shadow-2xl p-1.5 space-y-1 animate-backdrop"
        >
          {!streaming && (
            <button
              type="button"
              onClick={() => {
                setMuted((m) => !m);
              }}
              className="w-full h-9 px-2.5 rounded-xl hover:bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-primary)] flex items-center justify-between cursor-pointer"
            >
              <span className="flex items-center gap-2">
                {muted ? <VolumeX className="w-3.5 h-3.5 text-[var(--accent-core)]" /> : <Volume2 className="w-3.5 h-3.5" />}
                {muted ? 'Unmute Audio' : 'Mute Audio'}
              </span>
              <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                {muted ? 'Muted' : `${volumePct}%`}
              </span>
            </button>
          )}

          <div className="px-2 py-1 flex items-center gap-1 bg-[var(--bg-subtle)] rounded-xl">
            {(
              [
                { id: 'smooth', label: '60fps' },
                { id: 'balanced', label: 'HD' },
                { id: 'crisp', label: 'Crisp' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMirrorQuality(opt.id)}
                className={`flex-1 h-7 rounded-lg text-[11px] transition-colors cursor-pointer ${
                  mirrorQuality === opt.id
                    ? 'bg-[var(--text-primary)]/[0.14] text-[var(--text-primary)] font-semibold'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              rotateScreen(false);
              setStageMenuPos(null);
            }}
            className="w-full h-9 px-2.5 rounded-xl hover:bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-primary)] flex items-center justify-between cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <RotateCw className="w-3.5 h-3.5" />
              Rotate
            </span>
            <span className="text-[11px] text-[var(--text-muted)]">
              {rotation === 90 ? 'Landscape' : 'Portrait'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setFillMode((f) => (f === 'contain' ? 'cover' : 'contain'));
              setStageMenuPos(null);
            }}
            className="w-full h-9 px-2.5 rounded-xl hover:bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-primary)] flex items-center gap-2 cursor-pointer"
          >
            {fillMode === 'contain' ? <Expand className="w-3.5 h-3.5" /> : <Shrink className="w-3.5 h-3.5" />}
            {fillMode === 'contain' ? 'Fill Screen' : 'Fit Screen'}
          </button>

          {selfRole === 'mobile' && (
            <button
              type="button"
              onClick={() => {
                setInteractiveControl((v) => !v);
                setStageMenuPos(null);
              }}
              className="w-full h-9 px-2.5 rounded-xl hover:bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-primary)] flex items-center justify-between cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <MousePointerClick className="w-3.5 h-3.5" />
                Touch Control
              </span>
              <span className="text-[11px] text-[var(--accent-core)]">
                {interactiveControl ? 'On' : 'Off'}
              </span>
            </button>
          )}

          {selfRole === 'pc' && (
            <button
              type="button"
              onClick={() => {
                setStageMenuPos(null);
                void openPopoutPhoneFrame();
              }}
              className="w-full h-9 px-2.5 rounded-xl hover:bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-primary)] flex items-center gap-2 cursor-pointer"
            >
              <PictureInPicture2 className="w-3.5 h-3.5" />
              Pop Out Window
            </button>
          )}

          {showAndroidNavControls && (
            <div className="pt-1 border-t border-[var(--border-hairline)] flex items-center justify-around gap-1">
              <button
                type="button"
                onClick={() => sendNav('back')}
                aria-label="Back"
                className="flex-1 h-8 rounded-lg hover:bg-[var(--bg-subtle)] text-[var(--text-primary)] flex items-center justify-center cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => sendNav('home')}
                aria-label="Home"
                className="flex-1 h-8 rounded-lg hover:bg-[var(--bg-subtle)] text-[var(--text-primary)] flex items-center justify-center cursor-pointer"
              >
                <Circle className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => sendNav('recents')}
                aria-label="Recents"
                className="flex-1 h-8 rounded-lg hover:bg-[var(--bg-subtle)] text-[var(--text-primary)] flex items-center justify-center cursor-pointer"
              >
                <Square className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <div className="pt-1 border-t border-[var(--border-hairline)]">
            <button
              type="button"
              onClick={() => {
                setStageMenuPos(null);
                stopMirror();
              }}
              className="w-full h-9 px-2.5 rounded-xl hover:bg-red-500/15 text-xs font-semibold text-red-400 flex items-center gap-2 cursor-pointer"
            >
              <StopCircle className="w-3.5 h-3.5" />
              Stop Mirror
            </button>
          </div>
        </div>
      )}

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

      {/* Bottom bar removed — all extra stream controls live in right-click / options menu */}

      {/* True Fullscreen Interactive Overlay */}
      {isFullscreen && (
        <div className="fixed inset-0 z-[80] bg-black text-white flex flex-col items-center justify-center overflow-hidden select-none">
          <div
            onPointerDown={handleStagePointerDown}
            onPointerUp={handleStagePointerUp}
            onClick={(e) => handleStageClick(e, true)}
            onContextMenu={(e) => {
              e.preventDefault();
              setHudVisible((v) => !v);
            }}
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
                    interactiveControl ? 'text-[var(--accent-core)]' : 'text-white'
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
                  muted ? 'text-[var(--accent-core)]' : 'text-white'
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
