import React, { useCallback, useEffect, useRef, useState } from 'react';

interface OverlayScrollAreaProps {
  children: React.ReactNode;
  className?: string;
  viewportClassName?: string;
  /** Keep scroll strictly inside this container (never chains to parent) */
  containOverscroll?: boolean;
  /** Only act as an isolated scroll container on desktop (lg+); flow naturally on mobile */
  desktopOnly?: boolean;
  /** Optional scroll container ref passthrough */
  scrollRef?: React.RefObject<HTMLDivElement | null>;
  /** Hide delay after scrolling stops when not hovered (ms) */
  idleHideMs?: number;
  /** Horizontal offset class for the floating thumb track (defaults outside the right card edge) */
  thumbRightClass?: string;
  /** Disable custom wheel inertia temporarily (e.g. during active drag-and-drop reordering) */
  disableInertia?: boolean;
}

/**
 * Zero-displacement external overlay scroll container with Apple UIScrollView
 * inertial momentum scrolling (exponential velocity decay v(t) = v0 * d^t) and
 * subtle rubber-band overscroll resistance b = (1 - 1 / (x * c / D + 1)) * D.
 *
 * - Keeps child list cards 100% full width (no right padding stealing width).
 * - Renders a single thin floating thumb outside the right edge of the container:
 *   idle -> 0 opacity (after ~1.4s), hover -> subtle low opacity, scrolling -> medium opacity.
 */
export const OverlayScrollArea: React.FC<OverlayScrollAreaProps> = ({
  children,
  className = '',
  viewportClassName = '',
  containOverscroll = true,
  desktopOnly = false,
  scrollRef: externalRef,
  idleHideMs = 1400,
  thumbRightClass = 'right-[-9px]',
  disableInertia = false,
}) => {
  const internalRef = useRef<HTMLDivElement | null>(null);
  const viewportRef = externalRef ?? internalRef;
  const contentBounceRef = useRef<HTMLDivElement | null>(null);
  const thumbRef = useRef<HTMLDivElement | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);

  // Apple UIScrollView inertial physics state (desktop wheel + boundary rubber-band)
  const inertiaRafRef = useRef<number | null>(null);
  const velocityRef = useRef<number>(0); // px / ms
  const exactScrollRef = useRef<number>(0);
  const overscrollRawRef = useRef<number>(0);
  const lastFrameTsRef = useRef<number>(0);
  const disableInertiaRef = useRef<boolean>(disableInertia);
  disableInertiaRef.current = disableInertia;

  const [hasOverflow, setHasOverflow] = useState(false);
  const [isHovering, setIsHovering] = useState(false);
  const [isScrolling, setIsScrolling] = useState(false);

  const syncThumbGeometry = useCallback(() => {
    const el = viewportRef.current;
    const thumb = thumbRef.current;
    if (!el || !thumb) return false;

    const { scrollTop, scrollHeight, clientHeight } = el;
    const maxScroll = scrollHeight - clientHeight;
    if (maxScroll <= 2 || clientHeight <= 0) {
      setHasOverflow(false);
      return false;
    }

    setHasOverflow(true);
    const trackPadding = 6;
    const trackHeight = Math.max(24, clientHeight - trackPadding * 2);
    const thumbHeight = Math.max(28, Math.round((clientHeight / scrollHeight) * trackHeight));
    const maxTravel = Math.max(0, trackHeight - thumbHeight);
    const ratio = Math.max(0, Math.min(1, scrollTop / maxScroll));
    const offsetY = Math.round(ratio * maxTravel);

    thumb.style.height = `${thumbHeight}px`;
    thumb.style.transform = `translate3d(0, ${offsetY}px, 0)`;
    return true;
  }, [viewportRef]);

  const applyRubberBandTransform = useCallback((rawOverscroll: number, viewportHeight: number) => {
    const node = contentBounceRef.current;
    if (!node) return;
    if (Math.abs(rawOverscroll) < 0.25) {
      node.style.transform = '';
      return;
    }
    const dim = Math.max(220, viewportHeight);
    const c = 0.55; // Apple UIScrollView rubber-band constant
    const absX = Math.min(Math.abs(rawOverscroll), dim * 0.45);
    const dampened = (1 - 1 / ((absX * c) / dim + 1)) * dim * 0.32;
    const signed = rawOverscroll > 0 ? -dampened : dampened;
    node.style.transform = `translate3d(0, ${signed.toFixed(2)}px, 0)`;
  }, []);

  const stopInertiaLoop = useCallback(() => {
    if (inertiaRafRef.current !== null) {
      window.cancelAnimationFrame(inertiaRafRef.current);
      inertiaRafRef.current = null;
    }
    velocityRef.current = 0;
    overscrollRawRef.current = 0;
    if (contentBounceRef.current) {
      contentBounceRef.current.style.transform = '';
    }
  }, []);

  const bumpScrollIndicator = useCallback(() => {
    if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      const overflow = syncThumbGeometry();
      if (!overflow) {
        setIsScrolling(false);
        return;
      }
      setIsScrolling(true);
      if (hideTimerRef.current !== null) window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = window.setTimeout(() => {
        setIsScrolling(false);
        hideTimerRef.current = null;
      }, idleHideMs);
    });
  }, [idleHideMs, syncThumbGeometry]);

  const handleScroll = useCallback(() => {
    bumpScrollIndicator();
  }, [bumpScrollIndicator]);

  // Apple UIScrollView exponential-decay momentum physics for desktop wheel scrolling
  useEffect(() => {
    const el = viewportRef.current;
    if (!el || typeof window === 'undefined') return;

    const prefersReduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const stepPhysics = (ts: number) => {
      const target = viewportRef.current;
      if (!target || disableInertiaRef.current) {
        stopInertiaLoop();
        return;
      }
      const dt = lastFrameTsRef.current ? Math.min(34, Math.max(4, ts - lastFrameTsRef.current)) : 16;
      lastFrameTsRef.current = ts;

      const maxScroll = Math.max(0, target.scrollHeight - target.clientHeight);
      if (maxScroll <= 1) {
        stopInertiaLoop();
        return;
      }

      // Exponential velocity decay: v(t) = v0 * d^dt (Apple UIScrollView inertial feel)
      const decay = Math.pow(0.9918, dt);
      const nextVel = velocityRef.current * decay;
      const avgVel = (velocityRef.current + nextVel) * 0.5;
      velocityRef.current = nextVel;

      let nextPos = exactScrollRef.current + avgVel * dt;

      if (nextPos < 0) {
        overscrollRawRef.current += nextPos * 0.55;
        nextPos = 0;
        velocityRef.current *= 0.62;
      } else if (nextPos > maxScroll) {
        overscrollRawRef.current += (nextPos - maxScroll) * 0.55;
        nextPos = maxScroll;
        velocityRef.current *= 0.62;
      } else if (Math.abs(overscrollRawRef.current) > 0.1) {
        overscrollRawRef.current *= Math.pow(0.84, dt / 16);
      }

      exactScrollRef.current = nextPos;
      if (Math.abs(target.scrollTop - nextPos) >= 0.35) {
        target.scrollTop = nextPos;
      }

      // Critically damped spring return for overscroll rubber-band
      if (Math.abs(overscrollRawRef.current) > 0.15) {
        overscrollRawRef.current *= Math.pow(0.82, dt / 16);
        applyRubberBandTransform(overscrollRawRef.current, target.clientHeight);
      } else if (overscrollRawRef.current !== 0) {
        overscrollRawRef.current = 0;
        applyRubberBandTransform(0, target.clientHeight);
      }

      syncThumbGeometry();

      if (Math.abs(velocityRef.current) < 0.025 && Math.abs(overscrollRawRef.current) < 0.25) {
        velocityRef.current = 0;
        overscrollRawRef.current = 0;
        applyRubberBandTransform(0, target.clientHeight);
        inertiaRafRef.current = null;
        return;
      }

      inertiaRafRef.current = window.requestAnimationFrame(stepPhysics);
    };

    const onWheel = (e: WheelEvent) => {
      if (disableInertiaRef.current || e.ctrlKey || e.metaKey) return;
      if (desktopOnly && window.innerWidth < 1024) return;
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;

      const maxScroll = el.scrollHeight - el.clientHeight;
      if (maxScroll <= 2) return;

      // Normalize wheel delta across mouse notches (line/page) and precision trackpads (pixel)
      let deltaPx = e.deltaY;
      if (e.deltaMode === 1) deltaPx *= 28;
      else if (e.deltaMode === 2) deltaPx *= el.clientHeight * 0.85;

      // Allow parent scrolling only when containOverscroll is false and already at edge
      if (!containOverscroll) {
        if ((deltaPx < 0 && el.scrollTop <= 0) || (deltaPx > 0 && el.scrollTop >= maxScroll)) {
          return;
        }
      }

      e.preventDefault();

      if (inertiaRafRef.current === null) {
        exactScrollRef.current = el.scrollTop;
        lastFrameTsRef.current = performance.now();
      }

      // Impulse scaled for silky Apple-like acceleration without feeling floaty
      const isFineTrackpad = e.deltaMode === 0 && Math.abs(deltaPx) < 42;
      const impulse = isFineTrackpad ? deltaPx * 0.0115 : deltaPx * 0.0082;
      const maxVel = 4.2;
      velocityRef.current = Math.max(-maxVel, Math.min(maxVel, velocityRef.current * 0.65 + impulse));

      bumpScrollIndicator();
      if (inertiaRafRef.current === null) {
        inertiaRafRef.current = window.requestAnimationFrame(stepPhysics);
      }
    };

    const onPointerDown = () => {
      // Yield immediately if user grabs content or begins dragging
      if (inertiaRafRef.current !== null) {
        stopInertiaLoop();
      }
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('pointerdown', onPointerDown, { passive: true });
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('pointerdown', onPointerDown);
      stopInertiaLoop();
    };
  }, [
    viewportRef,
    desktopOnly,
    containOverscroll,
    bumpScrollIndicator,
    applyRubberBandTransform,
    syncThumbGeometry,
    stopInertiaLoop,
  ]);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;

    syncThumbGeometry();

    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      syncThumbGeometry();
    });
    ro.observe(el);
    if (el.firstElementChild) {
      ro.observe(el.firstElementChild);
    }

    return () => {
      ro.disconnect();
    };
  }, [syncThumbGeometry, viewportRef]);

  useEffect(() => {
    return () => {
      if (hideTimerRef.current !== null) window.clearTimeout(hideTimerRef.current);
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
      stopInertiaLoop();
    };
  }, [stopInertiaLoop]);

  const handleMouseEnter = () => {
    syncThumbGeometry();
    setIsHovering(true);
  };

  const handleMouseLeave = () => {
    setIsHovering(false);
  };

  // Apply `no-scrollbar` unconditionally + hardware touch momentum on mobile
  const scrollClasses = desktopOnly
    ? `w-full lg:h-full lg:overflow-y-auto no-scrollbar apple-inertial-scroll ${containOverscroll ? 'lg:overscroll-contain' : ''}`
    : `w-full h-full overflow-y-auto no-scrollbar apple-inertial-scroll ${containOverscroll ? 'overscroll-contain' : ''}`;

  const thumbOpacityClass = !hasOverflow
    ? 'opacity-0'
    : isScrolling
      ? 'opacity-[0.58]'
      : isHovering
        ? 'opacity-[0.26]'
        : 'opacity-0';

  return (
    <div
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      className={`relative min-h-0 overflow-visible ${className}`}
    >
      <div
        ref={viewportRef}
        onScroll={handleScroll}
        className={scrollClasses}
      >
        <div
          ref={contentBounceRef}
          className={`w-full will-change-transform ${viewportClassName}`}
        >
          {children}
        </div>
      </div>

      {/* Zero-displacement external floating thumb outside the card column width */}
      <div
        aria-hidden="true"
        className={`${desktopOnly ? 'hidden lg:block' : ''} pointer-events-none absolute top-1.5 bottom-1.5 ${thumbRightClass} w-[3.5px] z-30 transition-opacity duration-300 ease-out ${thumbOpacityClass}`}
      >
        <div
          ref={thumbRef}
          className="w-full rounded-full bg-[var(--text-muted)] will-change-transform"
          style={{ height: 30, transform: 'translate3d(0, 0, 0)' }}
        />
      </div>
    </div>
  );
};
