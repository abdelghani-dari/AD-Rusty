import React, { useEffect, useRef, useState } from 'react';
import {
  Expand,
  Maximize2,
  Minimize2,
  MoreVertical,
  PictureInPicture2,
  Play,
  RotateCw,
  Shrink,
  StopCircle,
  Tv,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import { useVideoPip } from '../hooks/useVideoPip';
import { useBackHandler } from '../hooks/useBackStack';
import type { PeerRole } from '../types/rusty';
import { RustButton } from '../components/RustButton';
import { ArcSpinner } from '../components/CustomIcons';
import { useAppPreferences } from '../hooks/useAppPreferences';
import { FluentIcon } from '../components/FluentIllustrations';

interface VideoPipViewProps {
  session: RustySessionApi;
  selfRole: PeerRole;
  autoStartCapture?: boolean;
  onAutoStartHandled?: () => void;
}

export const VideoPipView: React.FC<VideoPipViewProps> = ({
  selfRole,
  autoStartCapture = false,
  onAutoStartHandled,
}) => {
  const { illustrationMode } = useAppPreferences();
  const {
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
  } = useVideoPip();

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [rotated, setRotated] = useState(false);
  const [showHud, setShowHud] = useState(true);
  const [menuPos, setMenuPos] = useState<{ x: number; y: number } | null>(null);

  const inlineVideoRef = useRef<HTMLVideoElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useBackHandler(Boolean(menuPos), () => setMenuPos(null));

  useBackHandler(isFullscreen, () => {
    setIsFullscreen(false);
    setRotated(false);
  });

  useEffect(() => {
    if (autoStartCapture && selfRole === 'pc') {
      onAutoStartHandled?.();
      void startTabCast();
    }
  }, [autoStartCapture, onAutoStartHandled, selfRole, startTabCast]);

  const handleToggleFloatingPip = async () => {
    if (!hasVideo) return;
    if (floatingOpen) {
      setFloatingOpen(false);
      return;
    }
    setIsFullscreen(false);
    setRotated(false);
    setFloatingOpen(true);
  };

  return (
    <div
      onClick={() => {
        if (menuPos) setMenuPos(null);
      }}
      className="w-full h-full flex flex-col min-h-0 select-none"
    >
      {selfRole === 'pc' && incomingPhoneRequest && !streaming && (
        <div className="surface-card rounded-2xl px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-[var(--bg-subtle)] text-[var(--accent-core)] flex items-center justify-center shrink-0">
              <Tv className="w-4.5 h-4.5" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold">Phone requested Video PiP</p>
              <p className="text-[11px] text-[var(--text-muted)]">
                Pick a playing tab/window or drop a local video to cast at 60fps
              </p>
            </div>
          </div>
          <RustButton variant="primary" size="sm" onClick={() => void startTabCast()}>
            <Play className="w-3.5 h-3.5" />
            Pick Video Tab
          </RustButton>
        </div>
      )}

      {/* Responsive Stage: Full-height video player + right-click/menu controls */}
      <div
        onClick={() => {
          if (menuPos) {
            setMenuPos(null);
            return;
          }
          if (isFullscreen) setShowHud((v) => !v);
        }}
        onContextMenu={(e) => {
          if (!hasVideo) return;
          e.preventDefault();
          e.stopPropagation();
          setMenuPos({
            x: Math.min(window.innerWidth - 220, Math.max(12, e.clientX)),
            y: Math.min(window.innerHeight - 260, Math.max(12, e.clientY)),
          });
        }}
        className={
          isFullscreen
            ? 'fixed inset-0 z-[70] bg-black flex items-center justify-center overflow-hidden'
            : hasVideo
              ? 'relative flex-1 min-h-0 w-full rounded-[20px] overflow-hidden flex items-center justify-center bg-black'
              : 'relative flex-1 min-h-0 w-full rounded-[20px] overflow-hidden flex items-center justify-center bg-transparent'
        }
      >
        <video
          ref={(el) => {
            inlineVideoRef.current = el;
            attachVideo(el);
          }}
          src={localVideoUrl || undefined}
          autoPlay
          playsInline
          muted={muted || streaming}
          controls={Boolean(localVideoUrl) && !streaming}
          style={
            isFullscreen && rotated
              ? {
                  width: '100dvh',
                  height: '100dvw',
                  transform: 'rotate(90deg)',
                  maxWidth: 'none',
                  maxHeight: 'none',
                }
              : undefined
          }
          className={`bg-black transition-transform duration-200 w-full h-full ${
            cropFill ? 'object-cover' : 'object-contain'
          } ${hasVideo && !floatingOpen ? 'block' : 'hidden'}`}
        />

        {hasVideo && floatingOpen && (
          <div className="flex flex-col items-center justify-center gap-2 text-center px-6 py-8">
            <PictureInPicture2 className="w-7 h-7 text-[var(--accent-grad-from)]" />
            <p className="text-xs font-medium text-zinc-300">
              Playing in floating window across all tabs
            </p>
            <RustButton variant="secondary" size="sm" onClick={() => setFloatingOpen(false)}>
              Return to Stage
            </RustButton>
          </div>
        )}

        {/* Top-Right Minimal Overlays (Menu + Fullscreen) */}
        {hasVideo && !isFullscreen && !floatingOpen && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute top-3 right-3 z-20 flex items-center gap-1.5"
          >
            <button
              type="button"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setMenuPos((prev) =>
                  prev
                    ? null
                    : {
                        x: Math.min(window.innerWidth - 220, Math.max(12, r.right - 208)),
                        y: Math.min(window.innerHeight - 260, r.bottom + 8),
                      }
                );
              }}
              aria-label="Video options"
              className="w-9 h-9 rounded-xl bg-black/60 hover:bg-black/80 backdrop-blur-md text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              <MoreVertical className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setFloatingOpen(false);
                setShowHud(true);
                setIsFullscreen(true);
              }}
              aria-label="Enter fullscreen"
              className="w-9 h-9 rounded-xl bg-black/60 hover:bg-black/80 backdrop-blur-md text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              <Maximize2 className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Floating Fullscreen Controls */}
        {isFullscreen && showHud && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[75] flex items-center gap-2 px-3 py-2 rounded-full bg-black/75 backdrop-blur-md"
          >
            <button
              type="button"
              onClick={() => setMuted((m) => !m)}
              aria-label={muted ? 'Unmute' : 'Mute'}
              className={`w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center ${
                muted ? 'text-[var(--accent-grad-from)]' : 'text-white'
              }`}
            >
              {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setCropFill((c) => !c)}
              aria-label="Crop to fill screen"
              className={`w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center ${
                cropFill ? 'text-[var(--accent-grad-from)]' : 'text-white'
              }`}
            >
              {cropFill ? <Shrink className="w-4 h-4" /> : <Expand className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setRotated((r) => !r)}
              aria-label="Rotate screen"
              className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"
            >
              <RotateCw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => void handleToggleFloatingPip()}
              aria-label="Pop out floating PiP"
              className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"
            >
              <PictureInPicture2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setIsFullscreen(false);
                setRotated(false);
              }}
              aria-label="Exit fullscreen"
              className="w-10 h-10 rounded-full bg-white/20 hover:bg-white/30 text-white flex items-center justify-center"
            >
              <Minimize2 className="w-4 h-4" />
            </button>
          </div>
        )}

        {!hasVideo && (
          <div className="w-full max-w-sm mx-auto flex flex-col items-center justify-center gap-4 px-5 py-7 text-center">
            {requestingFromPc ? (
              <ArcSpinner size={28} />
            ) : illustrationMode ? (
              <FluentIcon id="pip" size={46} />
            ) : (
              <div className="w-12 h-12 rounded-2xl bg-[var(--bg-subtle)] flex items-center justify-center text-[var(--text-secondary)]">
                <PictureInPicture2 className="w-6 h-6" strokeWidth={1.7} />
              </div>
            )}

            <div className="space-y-1">
              <p className="text-[15px] font-semibold text-[var(--text-primary)]">
                {selfRole === 'mobile'
                  ? requestingFromPc
                    ? 'Waiting for PC video'
                    : 'Watch PC Video in PiP'
                  : 'Cast Video to Phone (60fps)'}
              </p>
              <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                {selfRole === 'mobile'
                  ? 'Low-latency stream with floating resizable PiP window across tabs'
                  : 'Pick a playing browser tab, window, or direct local video'}
              </p>
            </div>

            <div className="w-full flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2 pt-1">
              <input
                ref={fileRef}
                type="file"
                accept="video/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) {
                    const objUrl = URL.createObjectURL(f);
                    setLocalVideoUrl(objUrl);
                  }
                  e.target.value = '';
                }}
              />
              <RustButton
                variant="secondary"
                size="md"
                onClick={() => fileRef.current?.click()}
                className="w-full sm:w-auto"
              >
                Local Video
              </RustButton>

              {selfRole === 'mobile' ? (
                <RustButton
                  variant="primary"
                  size="md"
                  onClick={requestPcVideoFromPhone}
                  disabled={requestingFromPc}
                  className="w-full sm:w-auto"
                >
                  {requestingFromPc && <ArcSpinner size={15} />}
                  {requestingFromPc ? 'Waiting for PC' : 'Watch PC Video'}
                </RustButton>
              ) : (
                <RustButton
                  variant="primary"
                  size="md"
                  onClick={() => void startTabCast()}
                  className="w-full sm:w-auto"
                >
                  Pick Video Tab
                </RustButton>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Right-Click / Options Popover Menu */}
      {hasVideo && menuPos && (
        <div
          onClick={(e) => e.stopPropagation()}
          style={{ left: menuPos.x, top: menuPos.y }}
          className="fixed z-[75] w-52 rounded-2xl surface-elevated border border-[var(--border-subtle)] shadow-2xl p-1.5 space-y-1 animate-backdrop"
        >
          <button
            type="button"
            onClick={() => {
              setMuted((m) => !m);
              setMenuPos(null);
            }}
            className="w-full h-9 px-2.5 rounded-xl hover:bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-primary)] flex items-center gap-2 cursor-pointer"
          >
            {muted ? <VolumeX className="w-3.5 h-3.5 text-[var(--accent-core)]" /> : <Volume2 className="w-3.5 h-3.5" />}
            {muted ? 'Unmute Audio' : 'Mute Audio'}
          </button>

          <button
            type="button"
            onClick={() => {
              setCropFill((c) => !c);
              setMenuPos(null);
            }}
            className="w-full h-9 px-2.5 rounded-xl hover:bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-primary)] flex items-center gap-2 cursor-pointer"
          >
            {cropFill ? <Shrink className="w-3.5 h-3.5" /> : <Expand className="w-3.5 h-3.5" />}
            {cropFill ? 'Fit Screen' : 'Crop Fill'}
          </button>

          <button
            type="button"
            onClick={() => {
              setRotated((r) => !r);
              setMenuPos(null);
            }}
            className="w-full h-9 px-2.5 rounded-xl hover:bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-primary)] flex items-center gap-2 cursor-pointer"
          >
            <RotateCw className="w-3.5 h-3.5" />
            Rotate
          </button>

          {selfRole === 'pc' && localVideoUrl && !streaming && (
            <button
              type="button"
              onClick={() => {
                setMenuPos(null);
                if (inlineVideoRef.current) {
                  void startLocalVideoStream(inlineVideoRef.current);
                }
              }}
              className="w-full h-9 px-2.5 rounded-xl hover:bg-[var(--bg-subtle)] text-xs font-medium text-[var(--accent-core)] flex items-center gap-2 cursor-pointer"
            >
              <Tv className="w-3.5 h-3.5" />
              Stream to Phone
            </button>
          )}

          {selfRole === 'pc' && (
            <button
              type="button"
              onClick={() => {
                setMenuPos(null);
                void startTabCast();
              }}
              className="w-full h-9 px-2.5 rounded-xl hover:bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-primary)] flex items-center gap-2 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              Switch Tab
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setMenuPos(null);
              void handleToggleFloatingPip();
            }}
            className="w-full h-9 px-2.5 rounded-xl hover:bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-primary)] flex items-center gap-2 cursor-pointer"
          >
            <PictureInPicture2 className="w-3.5 h-3.5" />
            {floatingOpen ? 'Dock PiP' : 'Pop Out PiP'}
          </button>

          {(streaming || receiving) && (
            <div className="pt-1 border-t border-[var(--border-hairline)]">
              <button
                type="button"
                onClick={() => {
                  setMenuPos(null);
                  stopCast();
                }}
                className="w-full h-9 px-2.5 rounded-xl hover:bg-red-500/15 text-xs font-semibold text-red-400 flex items-center gap-2 cursor-pointer"
              >
                <StopCircle className="w-3.5 h-3.5" />
                Stop
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
