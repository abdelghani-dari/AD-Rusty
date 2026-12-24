import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ZoomIn, ZoomOut } from 'lucide-react';

interface ZoomableMediaStageProps {
  src: string;
  alt: string;
  isVideo?: boolean;
  className?: string;
  onSwipePrev?: () => void;
  onSwipeNext?: () => void;
  canSwipePrev?: boolean;
  canSwipeNext?: boolean;
}

/**
 * True edge-to-edge full-viewport zoom & swipe media stage:
 * - Expands across 100% of screen width & height when zoomed (never clipped to initial aspect-ratio box!).
 * - Supports pinch-to-zoom (1x–5x), double-tap zoom, mouse-wheel zoom, +/- buttons, and full-edge panning.
 * - Supports smooth horizontal swipe-to-prev / swipe-to-next media when at 1x scale!
 */
export const ZoomableMediaStage: React.FC<ZoomableMediaStageProps> = ({
  src,
  alt,
  isVideo = false,
  className = 'max-w-full max-h-full w-auto h-auto object-contain select-none',
  onSwipePrev,
  onSwipeNext,
  canSwipePrev = false,
  canSwipeNext = false,
}) => {
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [swipeX, setSwipeX] = useState(0);
  const [animating, setAnimating] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const mediaRef = useRef<HTMLElement | null>(null);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{
    startDist: number;
    startScale: number;
  } | null>(null);
  const panRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    startedAt: number;
    mode: 'pan' | 'swipe';
  } | null>(null);
  const lastTapRef = useRef<number>(0);

  useEffect(() => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
    setSwipeX(0);
    setAnimating(false);
    pointersRef.current.clear();
    pinchRef.current = null;
    panRef.current = null;
  }, [src]);

  const clampScale = (next: number) => Math.max(1, Math.min(5, next));

  const clampOffset = useCallback((x: number, y: number, currentScale: number) => {
    if (currentScale <= 1.01) return { x: 0, y: 0 };
    const stage = stageRef.current;
    const media = mediaRef.current;
    if (!stage || !media) {
      const fallbackMax = (currentScale - 1) * 420;
      return {
        x: Math.max(-fallbackMax, Math.min(fallbackMax, x)),
        y: Math.max(-fallbackMax, Math.min(fallbackMax, y)),
      };
    }
    const sw = stage.clientWidth;
    const sh = stage.clientHeight;
    const baseW = media.offsetWidth || sw;
    const baseH = media.offsetHeight || sh;
    const maxPanX = Math.max(0, (baseW * currentScale - sw) / 2 + 48);
    const maxPanY = Math.max(0, (baseH * currentScale - sh) / 2 + 48);
    return {
      x: Math.max(-maxPanX, Math.min(maxPanX, x)),
      y: Math.max(-maxPanY, Math.min(maxPanY, y)),
    };
  }, []);

  const stepZoom = (delta: number) => {
    setAnimating(true);
    setScale((prev) => {
      const next = clampScale(Number((prev + delta).toFixed(2)));
      setOffset((o) => clampOffset(o.x, o.y, next));
      return next;
    });
  };

  const resetZoom = () => {
    setAnimating(true);
    setScale(1);
    setOffset({ x: 0, y: 0 });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Allow native video controls at bottom of video to remain clickable when not zoomed
    if (isVideo && scale <= 1.02) {
      const target = e.target as HTMLElement;
      if (target.tagName === 'VIDEO') {
        const rect = target.getBoundingClientRect();
        if (e.clientY > rect.bottom - 56) return;
      }
    }
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events
    }
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    setAnimating(false);

    if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      pinchRef.current = { startDist: Math.max(10, dist), startScale: scale };
      panRef.current = null;
      setSwipeX(0);
    } else if (pointersRef.current.size === 1) {
      const now = Date.now();
      if (now - lastTapRef.current < 280) {
        lastTapRef.current = 0;
        setAnimating(true);
        if (scale > 1.15) {
          setScale(1);
          setOffset({ x: 0, y: 0 });
        } else {
          const targetScale = 2.6;
          const stage = stageRef.current;
          let ox = 0;
          let oy = 0;
          if (stage) {
            const r = stage.getBoundingClientRect();
            ox = (r.left + r.width / 2 - e.clientX) * (targetScale - 1) * 0.65;
            oy = (r.top + r.height / 2 - e.clientY) * (targetScale - 1) * 0.65;
          }
          setScale(targetScale);
          setOffset(clampOffset(ox, oy, targetScale));
        }
        return;
      }
      lastTapRef.current = now;
      panRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        origX: offset.x,
        origY: offset.y,
        startedAt: now,
        mode: scale > 1.02 ? 'pan' : 'swipe',
      };
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2 && pinchRef.current) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const nextScale = clampScale(
        pinchRef.current.startScale * (dist / pinchRef.current.startDist)
      );
      setScale(nextScale);
      setOffset((prev) => clampOffset(prev.x, prev.y, nextScale));
      return;
    }

    if (pointersRef.current.size === 1 && panRef.current) {
      const dx = e.clientX - panRef.current.startX;
      const dy = e.clientY - panRef.current.startY;
      if (panRef.current.mode === 'pan' && scale > 1.02) {
        setOffset(clampOffset(panRef.current.origX + dx, panRef.current.origY + dy, scale));
      } else if (panRef.current.mode === 'swipe' && (canSwipePrev || canSwipeNext)) {
        if (Math.abs(dx) > Math.abs(dy) * 0.85) {
          let resisted = dx;
          if (dx > 0 && !canSwipePrev) resisted = dx * 0.22;
          if (dx < 0 && !canSwipeNext) resisted = dx * 0.22;
          setSwipeX(resisted);
        }
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) {
      pinchRef.current = null;
    }
    if (pointersRef.current.size === 0) {
      const pan = panRef.current;
      panRef.current = null;

      if (pan && pan.mode === 'swipe' && scale <= 1.02) {
        const dx = e.clientX - pan.startX;
        const dt = Math.max(1, Date.now() - pan.startedAt);
        const velocity = Math.abs(dx) / dt;
        const shouldSlide = Math.abs(dx) > 56 || (Math.abs(dx) > 26 && velocity > 0.35);

        if (shouldSlide && dx < 0 && canSwipeNext && onSwipeNext) {
          setSwipeX(0);
          onSwipeNext();
          return;
        }
        if (shouldSlide && dx > 0 && canSwipePrev && onSwipePrev) {
          setSwipeX(0);
          onSwipePrev();
          return;
        }
        setAnimating(true);
        setSwipeX(0);
      }

      if (scale <= 1.03) {
        setAnimating(true);
        setScale(1);
        setOffset({ x: 0, y: 0 });
      }
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.stopPropagation();
    setAnimating(false);
    const next = clampScale(scale + (e.deltaY < 0 ? 0.32 : -0.32));
    setScale(next);
    setOffset((prev) => clampOffset(prev.x, prev.y, next));
  };

  const tx = scale > 1.02 ? offset.x : swipeX;
  const ty = scale > 1.02 ? offset.y : 0;

  return (
    <div
      ref={stageRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onWheel={handleWheel}
      className="relative w-full h-full flex items-center justify-center overflow-hidden touch-none select-none"
    >
      {isVideo ? (
        <video
          ref={(el) => {
            mediaRef.current = el;
          }}
          src={src}
          controls
          autoPlay
          playsInline
          style={{
            transform: `translate3d(${tx}px, ${ty}px, 0) scale(${scale})`,
            transition: animating ? 'transform 210ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none',
            willChange: 'transform',
          }}
          className={className}
        />
      ) : (
        <img
          ref={(el) => {
            mediaRef.current = el;
          }}
          src={src}
          alt={alt}
          draggable={false}
          referrerPolicy="no-referrer"
          style={{
            transform: `translate3d(${tx}px, ${ty}px, 0) scale(${scale})`,
            transition: animating ? 'transform 210ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none',
            willChange: 'transform',
          }}
          className={className}
        />
      )}

      {/* Subtle Floating Bottom Zoom Controls (above safe area) */}
      <div
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-30 flex items-center gap-1 px-1.5 py-1 rounded-full bg-black/65 backdrop-blur-md border border-white/10 text-white"
      >
        <button
          type="button"
          onClick={() => stepZoom(-0.5)}
          disabled={scale <= 1.01}
          aria-label="Zoom out"
          className="w-8 h-8 rounded-full hover:bg-white/15 disabled:opacity-35 flex items-center justify-center transition-colors cursor-pointer"
        >
          <ZoomOut className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={resetZoom}
          className="px-2.5 h-8 rounded-full hover:bg-white/15 text-[11px] font-mono font-semibold tabular-nums transition-colors cursor-pointer"
        >
          {scale.toFixed(1)}×
        </button>
        <button
          type="button"
          onClick={() => stepZoom(0.5)}
          disabled={scale >= 4.95}
          aria-label="Zoom in"
          className="w-8 h-8 rounded-full hover:bg-white/15 disabled:opacity-35 flex items-center justify-center transition-colors cursor-pointer"
        >
          <ZoomIn className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
