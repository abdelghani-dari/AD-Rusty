import React, { useEffect, useRef, useState } from 'react';
import {
  Expand,
  Maximize2,
  Minimize2,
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

  const inlineVideoRef = useRef<HTMLVideoElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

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
    <div className="max-w-4xl mx-auto space-y-4 select-none">
      {selfRole === 'pc' && incomingPhoneRequest && !streaming && (
        <div className="surface-card rounded-2xl px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-[var(--bg-subtle)] text-[#EA580C] flex items-center justify-center shrink-0">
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

      {/* Responsive Stage: Ultra-low-latency 60fps video player + Fill/Crop theater mode */}
      <div
        onClick={() => {
          if (isFullscreen) setShowHud((v) => !v);
        }}
        className={
          isFullscreen
            ? 'fixed inset-0 z-[70] bg-black flex items-center justify-center overflow-hidden'
            : hasVideo
              ? 'relative w-full aspect-video rounded-[20px] surface-card overflow-hidden flex items-center justify-center bg-black'
              : 'relative w-full min-h-[250px] sm:aspect-video rounded-[20px] surface-card overflow-hidden flex items-center justify-center'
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
            <PictureInPicture2 className="w-7 h-7 text-[#FF9442]" />
            <p className="text-xs font-medium text-zinc-300">
              Playing in floating window across all tabs
            </p>
            <RustButton variant="secondary" size="sm" onClick={() => setFloatingOpen(false)}>
              Return to Stage
            </RustButton>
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
                muted ? 'text-[#FF853D]' : 'text-white'
              }`}
            >
              {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setCropFill((c) => !c)}
              aria-label="Crop to fill screen"
              className={`w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center ${
                cropFill ? 'text-[#FF853D]' : 'text-white'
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
            <div className="w-12 h-12 rounded-2xl bg-[var(--bg-subtle)] flex items-center justify-center text-[var(--text-secondary)]">
              {requestingFromPc ? (
                <ArcSpinner size={24} />
              ) : (
                <PictureInPicture2 className="w-6 h-6" strokeWidth={1.7} />
              )}
            </div>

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
              {selfRole === 'mobile' ? (
                <RustButton
                  variant="primary"
                  size="md"
                  onClick={requestPcVideoFromPhone}
                  disabled={requestingFromPc}
                  className="w-full sm:w-auto"
                >
                  {requestingFromPc ? (
                    <ArcSpinner size={15} />
                  ) : (
                    <Tv className="w-4 h-4" />
                  )}
                  {requestingFromPc ? 'Waiting for PC' : 'Watch PC Video'}
                </RustButton>
              ) : (
                <RustButton
                  variant="primary"
                  size="md"
                  onClick={() => void startTabCast()}
                  className="w-full sm:w-auto"
                >
                  <Play className="w-4 h-4" />
                  Pick Video Tab
                </RustButton>
              )}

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
                <Upload className="w-4 h-4" />
                Local Video
              </RustButton>
            </div>
          </div>
        )}
      </div>

      {/* Clean Responsive Player Controls Bar */}
      <div className="surface-card rounded-[16px] p-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <RustButton variant="secondary" size="sm" onClick={() => setMuted((m) => !m)}>
            {muted ? <VolumeX className="w-3.5 h-3.5 text-[#EA580C]" /> : <Volume2 className="w-3.5 h-3.5" />}
            {muted ? 'Unmute' : 'Audio'}
          </RustButton>

          {hasVideo && (
            <>
              <RustButton
                variant="secondary"
                size="sm"
                onClick={() => setCropFill((c) => !c)}
              >
                {cropFill ? <Shrink className="w-3.5 h-3.5 text-[#EA580C]" /> : <Expand className="w-3.5 h-3.5" />}
                {cropFill ? 'Fit' : 'Crop Fill'}
              </RustButton>

              <RustButton
                variant="secondary"
                size="sm"
                onClick={() => {
                  setFloatingOpen(false);
                  setShowHud(true);
                  setIsFullscreen(true);
                }}
              >
                <Maximize2 className="w-3.5 h-3.5" />
                Fullscreen
              </RustButton>
            </>
          )}

          {selfRole === 'pc' && localVideoUrl && !streaming && (
            <RustButton
              variant="primary"
              size="sm"
              onClick={() => {
                if (inlineVideoRef.current) {
                  void startLocalVideoStream(inlineVideoRef.current);
                }
              }}
            >
              <Tv className="w-3.5 h-3.5" />
              Stream to Phone
            </RustButton>
          )}

          {hasVideo && (
            <RustButton
              variant={floatingOpen ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => void handleToggleFloatingPip()}
            >
              <PictureInPicture2 className="w-3.5 h-3.5" />
              {floatingOpen ? 'Dock PiP' : 'Pop Out PiP'}
            </RustButton>
          )}
        </div>

        {streaming || receiving ? (
          <RustButton variant="danger" size="sm" onClick={stopCast}>
            <StopCircle className="w-3.5 h-3.5" />
            Stop
          </RustButton>
        ) : (
          selfRole === 'pc' &&
          hasVideo && (
            <RustButton variant="secondary" size="sm" onClick={() => void startTabCast()}>
              <Play className="w-3.5 h-3.5" />
              Switch Tab
            </RustButton>
          )
        )}
      </div>
    </div>
  );
};
