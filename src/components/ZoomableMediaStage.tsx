import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { toPlayableMediaUrl } from '../lib/mediaUrl';

interface ZoomableMediaStageProps {
  src: string;
  alt: string;
  isVideo?: boolean;
  prevSrc?: string | null;
  prevIsVideo?: boolean;
  nextSrc?: string | null;
  nextIsVideo?: boolean;
  className?: string;
  onSwipePrev?: () => void;
  onSwipeNext?: () => void;
  canSwipePrev?: boolean;
  canSwipeNext?: boolean;
}

const SLIDE_GAP_PX = 16;

/**
 * Zero-blink Apple/Android Photos-style zoom & tape-sliding media stage:
 * - Uses direct DOM manipulation + useLayoutEffect reset so swapping src NEVER blinks 1-2 frames.
 * - Supports pinch-to-zoom (1x-5x), double-tap zoom, mouse-wheel zoom, and smooth 3-slot tape swiping.
 */
export const ZoomableMediaStage: React.FC<ZoomableMediaStageProps> = ({
  src,
  alt,
  isVideo = false,
  prevSrc = null,
  prevIsVideo = false,
  nextSrc = null,
  nextIsVideo = false,
  className = 'max-w-full max-h-full w-auto h-auto object-contain select-none',
  onSwipePrev,
  onSwipeNext,
  canSwipePrev = false,
  canSwipeNext = false,
}) => {
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [swipeActive, setSwipeActive] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const tapeRef = useRef<HTMLDivElement | null>(null);
  const mediaRef = useRef<HTMLElement | null>(null);
  const swipeXRef = useRef(0);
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
  const commitTimerRef = useRef<number | null>(null);

  const applyTapeTransform = useCallback((x: number, withTransition: boolean) => {
    swipeXRef.current = x;
    const el = tapeRef.current;
    if (!el) return;
    el.style.transition = withTransition
      ? 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1)'
      : 'none';
    el.style.transform = `translate3d(${x}px, 0, 0)`;
  }, []);

  // Synchronous pre-paint reset when src changes -> zero blink!
  useLayoutEffect(() => {
    if (commitTimerRef.current) {
      window.clearTimeout(commitTimerRef.current);
      commitTimerRef.current = null;
    }
    applyTapeTransform(0, false);
    setSwipeActive(false);
    setScale(1);
    setOffset({ x: 0, y: 0 });
    pointersRef.current.clear();
    pinchRef.current = null;
    panRef.current = null;
  }, [src, applyTapeTransform]);

  useEffect(() => {
    return () => {
      if (commitTimerRef.current) window.clearTimeout(commitTimerRef.current);
    };
  }, []);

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

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (commitTimerRef.current) return;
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

    if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      pinchRef.current = { startDist: Math.max(10, dist), startScale: scale };
      panRef.current = null;
      applyTapeTransform(0, false);
      setSwipeActive(false);
    } else if (pointersRef.current.size === 1) {
      const now = Date.now();
      if (now - lastTapRef.current < 280) {
        lastTapRef.current = 0;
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
        panRef.current = null;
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
      const next = clampScale(pinchRef.current.startScale * (dist / pinchRef.current.startDist));
      setScale(next);
      setOffset((prev) => clampOffset(prev.x, prev.y, next));
      return;
    }

    if (pointersRef.current.size === 1 && panRef.current) {
      const dx = e.clientX - panRef.current.startX;
      const dy = e.clientY - panRef.current.startY;
      if (panRef.current.mode === 'pan' && scale > 1.02) {
        setOffset(clampOffset(panRef.current.origX + dx, panRef.current.origY + dy, scale));
      } else if (panRef.current.mode === 'swipe' && (canSwipePrev || canSwipeNext)) {
        if (Math.abs(dx) > 4 && Math.abs(dx) > Math.abs(dy) * 0.8) {
          let resisted = dx;
          if (dx > 0 && !canSwipePrev) resisted = dx * 0.22;
          if (dx < 0 && !canSwipeNext) resisted = dx * 0.22;
          if (!swipeActive) setSwipeActive(true);
          applyTapeTransform(resisted, false);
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
        const stageW = stageRef.current?.clientWidth || window.innerWidth || 360;
        const shouldSlide = Math.abs(dx) > 54 || (Math.abs(dx) > 24 && velocity > 0.32);

        if (shouldSlide && dx < 0 && canSwipeNext && onSwipeNext) {
          applyTapeTransform(-(stageW + SLIDE_GAP_PX), true);
          commitTimerRef.current = window.setTimeout(() => {
            commitTimerRef.current = null;
            onSwipeNext();
          }, 195);
          return;
        }
        if (shouldSlide && dx > 0 && canSwipePrev && onSwipePrev) {
          applyTapeTransform(stageW + SLIDE_GAP_PX, true);
          commitTimerRef.current = window.setTimeout(() => {
            commitTimerRef.current = null;
            onSwipePrev();
          }, 195);
          return;
        }
        applyTapeTransform(0, true);
        window.setTimeout(() => {
          if (swipeXRef.current === 0) setSwipeActive(false);
        }, 205);
      }

      if (scale <= 1.03) {
        setScale(1);
        setOffset({ x: 0, y: 0 });
      }
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const next = clampScale(scale + (e.deltaY < 0 ? 0.32 : -0.32));
    setScale(next);
    setOffset((prev) => clampOffset(prev.x, prev.y, next));
  };

  const playableSrc = useMemo(
    () => (isVideo ? toPlayableMediaUrl(src) : src),
    [isVideo, src]
  );
  const playablePrevSrc = useMemo(
    () => (prevSrc && prevIsVideo ? toPlayableMediaUrl(prevSrc) : prevSrc),
    [prevIsVideo, prevSrc]
  );
  const playableNextSrc = useMemo(
    () => (nextSrc && nextIsVideo ? toPlayableMediaUrl(nextSrc) : nextSrc),
    [nextIsVideo, nextSrc]
  );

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
      <div
        ref={tapeRef}
        className="relative w-full h-full flex items-center justify-center will-change-transform"
      >
        {/* Left adjacent tape slide */}
        {swipeActive && canSwipePrev && playablePrevSrc && (
          <div
            style={{ transform: `translate3d(calc(-100% - ${SLIDE_GAP_PX}px), 0, 0)` }}
            className="absolute inset-0 flex items-center justify-center pointer-events-none"
          >
            {prevIsVideo ? (
              <video src={playablePrevSrc} muted playsInline className={className} />
            ) : (
              <img
                src={playablePrevSrc}
                alt=""
                draggable={false}
                referrerPolicy="no-referrer"
                className={className}
              />
            )}
          </div>
        )}

        {/* Center active slide */}
        {isVideo ? (
          <video
            key={playableSrc}
            ref={(el) => {
              mediaRef.current = el;
            }}
            src={playableSrc}
            controls
            autoPlay
            playsInline
            preload="auto"
            style={{
              transform: scale > 1.02 ? `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${scale})` : undefined,
              willChange: 'transform',
            }}
            className={className}
          />
        ) : (
          <img
            key={playableSrc}
            ref={(el) => {
              mediaRef.current = el;
            }}
            src={playableSrc}
            alt={alt}
            draggable={false}
            referrerPolicy="no-referrer"
            style={{
              transform: scale > 1.02 ? `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${scale})` : undefined,
              willChange: 'transform',
            }}
            className={className}
          />
        )}

        {/* Right adjacent tape slide */}
        {swipeActive && canSwipeNext && playableNextSrc && (
          <div
            style={{ transform: `translate3d(calc(100% + ${SLIDE_GAP_PX}px), 0, 0)` }}
            className="absolute inset-0 flex items-center justify-center pointer-events-none"
          >
            {nextIsVideo ? (
              <video src={playableNextSrc} muted playsInline className={className} />
            ) : (
              <img
                src={playableNextSrc}
                alt=""
                draggable={false}
                referrerPolicy="no-referrer"
                className={className}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
};
