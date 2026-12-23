import React, { useEffect, useRef, useState } from 'react';

interface ZoomableMediaStageProps {
  src: string;
  alt: string;
  className?: string;
}

/**
 * Fullscreen-only pinch-to-zoom (1x–4x), double-tap zoom, mouse-wheel zoom & pan stage.
 * Global app zoom remains locked; zoom gestures are intentionally enabled ONLY here.
 */
export const ZoomableMediaStage: React.FC<ZoomableMediaStageProps> = ({
  src,
  alt,
  className = 'max-h-[82vh] max-w-[92vw] rounded-xl object-contain',
}) => {
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [animating, setAnimating] = useState(false);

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
  } | null>(null);
  const lastTapRef = useRef<number>(0);

  useEffect(() => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
  }, [src]);

  const clampScale = (next: number) => Math.max(1, Math.min(4, next));

  const clampOffset = (x: number, y: number, currentScale: number) => {
    if (currentScale <= 1.01) return { x: 0, y: 0 };
    const maxPan = (currentScale - 1) * 260;
    return {
      x: Math.max(-maxPan, Math.min(maxPan, x)),
      y: Math.max(-maxPan, Math.min(maxPan, y)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    setAnimating(false);

    if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      pinchRef.current = { startDist: Math.max(10, dist), startScale: scale };
      panRef.current = null;
    } else if (pointersRef.current.size === 1) {
      const now = Date.now();
      if (now - lastTapRef.current < 280) {
        lastTapRef.current = 0;
        setAnimating(true);
        if (scale > 1.15) {
          setScale(1);
          setOffset({ x: 0, y: 0 });
        } else {
          setScale(2.5);
          setOffset({ x: 0, y: 0 });
        }
        return;
      }
      lastTapRef.current = now;
      if (scale > 1) {
        panRef.current = {
          startX: e.clientX,
          startY: e.clientY,
          origX: offset.x,
          origY: offset.y,
        };
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2 && pinchRef.current) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const nextScale = clampScale(pinchRef.current.startScale * (dist / pinchRef.current.startDist));
      setScale(nextScale);
      setOffset((prev) => clampOffset(prev.x, prev.y, nextScale));
      return;
    }

    if (pointersRef.current.size === 1 && panRef.current && scale > 1) {
      const dx = e.clientX - panRef.current.startX;
      const dy = e.clientY - panRef.current.startY;
      setOffset(clampOffset(panRef.current.origX + dx, panRef.current.origY + dy, scale));
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) {
      pinchRef.current = null;
    }
    if (pointersRef.current.size === 0) {
      panRef.current = null;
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
    const next = clampScale(scale + (e.deltaY < 0 ? 0.25 : -0.25));
    setScale(next);
    setOffset((prev) => clampOffset(prev.x, prev.y, next));
  };

  return (
    <div
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onWheel={handleWheel}
      className="relative w-full h-full flex items-center justify-center overflow-hidden touch-none select-none"
    >
      <img
        src={src}
        alt={alt}
        draggable={false}
        referrerPolicy="no-referrer"
        style={{
          transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${scale})`,
          transition: animating ? 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none',
          willChange: 'transform',
        }}
        className={className}
      />
      {scale > 1.05 && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setAnimating(true);
            setScale(1);
            setOffset({ x: 0, y: 0 });
          }}
          className="absolute bottom-3 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-black/70 backdrop-blur-md text-[11px] font-medium text-white tabular-nums"
        >
          {scale.toFixed(1)}× · Reset
        </button>
      )}
    </div>
  );
};
