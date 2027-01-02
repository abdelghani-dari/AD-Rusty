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
  /** Skip top touch rubber-band when a parent pull-to-refresh gesture owns the top edge */
  disableTopBounce?: boolean;
}

/**
 * Zero-displacement external overlay scroll container with Apple UIScrollView
 * inertial momentum scrolling (exponential velocity decay v(t) = v0 * d^t) and
 * smooth top & bottom rubber-band overscroll resistance b = (1 - 1 / (x * c / D + 1)) * D.
 *
 * - Keeps child list cards 100% full width (no right padding stealing width).
 * - Never spawns a horizontal scrollbar (`overflow-x-hidden` on scroll viewport).
 * - Renders a single thin floating thumb outside the right edge of the container:
 *   idle -> 0 opacity (after ~1.1s), hover -> subtle low opacity, scrolling -> higher opacity.
 */
export const OverlayScrollArea: React.FC<OverlayScrollAreaProps> = ({
  children,
  className = '',
  viewportClassName = '',
  containOverscroll = true,
  desktopOnly = false,
  scrollRef: externalRef,
  idleHideMs = 1100,
  thumbRightClass = 'right-[-9px]',
  disableInertia = false,
  disableTopBounce = false,
}) => {
  const internalRef = useRef<HTMLDivElement | null>(null);
  const viewportRef = externalRef ?? internalRef;
  const contentBounceRef = useRef<HTMLDivElement | null>(null);
  const thumbRef = useRef<HTMLDivElement | null>(null);
  const thumbDragRef = useRef<{
    pointerId: number;
    startY: number;
    offsetY: number;
    trackHeight: number;
    thumbHeight: number;
  } | null>(null);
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

  const applyRubberBandTransform = useCallback(
    (rawOverscroll: number, viewportHeight: number, animate = false) => {
      const node = contentBounceRef.current;
      if (!node) return;
      node.style.transition = animate ? 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none';
      if (Math.abs(rawOverscroll) < 0.25) {
        node.style.transform = '';
        return;
      }
      const dim = Math.max(220, viewportHeight);
      const c = 0.55; // Apple UIScrollView rubber-band constant
      const absX = Math.min(Math.abs(rawOverscroll), dim * 0.55);
      const dampened = (1 - 1 / ((absX * c) / dim + 1)) * dim * 0.36;
      const signed = rawOverscroll > 0 ? -dampened : dampened;
      node.style.transform = `translate3d(0, ${signed.toFixed(2)}px, 0)`;
    },
    []
  );

  const stopInertiaLoop = useCallback(() => {
    if (inertiaRafRef.current !== null) {
      window.cancelAnimationFrame(inertiaRafRef.current);
      inertiaRafRef.current = null;
    }
    velocityRef.current = 0;
    overscrollRawRef.current = 0;
    if (contentBounceRef.current) {
      contentBounceRef.current.style.transition = 'none';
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

  // Apple UIScrollView exponential-decay momentum physics for desktop wheel scrolling + top/bottom rubber-band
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
        overscrollRawRef.current += nextPos * 0.72;
        nextPos = 0;
        velocityRef.current *= 0.62;
      } else if (nextPos > maxScroll) {
        overscrollRawRef.current += (nextPos - maxScroll) * 0.72;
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
        overscrollRawRef.current *= Math.pow(0.83, dt / 16);
        applyRubberBandTransform(overscrollRawRef.current, target.clientHeight, false);
      } else if (overscrollRawRef.current !== 0) {
        overscrollRawRef.current = 0;
        applyRubberBandTransform(0, target.clientHeight, false);
      }

      syncThumbGeometry();

      if (Math.abs(velocityRef.current) < 0.025 && Math.abs(overscrollRawRef.current) < 0.25) {
        velocityRef.current = 0;
        overscrollRawRef.current = 0;
        applyRubberBandTransform(0, target.clientHeight, false);
        inertiaRafRef.current = null;
        return;
      }

      inertiaRafRef.current = window.requestAnimationFrame(stepPhysics);
    };

    let wallNudgeLatched: 'top' | 'bottom' | null = null;
    let wallLatchTimer: number | null = null;
    const armWallLatchReset = () => {
      if (wallLatchTimer !== null) window.clearTimeout(wallLatchTimer);
      wallLatchTimer = window.setTimeout(() => {
        wallNudgeLatched = null;
        wallLatchTimer = null;
      }, 340);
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

      const atTop = el.scrollTop <= 0.5;
      const atBottom = el.scrollTop >= maxScroll - 0.5;
      const pushingTopWall = atTop && deltaPx < 0;
      const pushingBottomWall = atBottom && deltaPx > 0;

      // Allow parent scrolling only when containOverscroll is false and already at edge
      if (!containOverscroll && (pushingTopWall || pushingBottomWall)) {
        return;
      }

      e.preventDefault();

      if (pushingTopWall || pushingBottomWall) {
        const edge: 'top' | 'bottom' = pushingTopWall ? 'top' : 'bottom';
        // Single subtle tactile boundary nudge per gesture — zero repeated wheel spam!
        if (wallNudgeLatched === edge) {
          armWallLatchReset();
          velocityRef.current = 0;
          return;
        }
        wallNudgeLatched = edge;
        armWallLatchReset();
        if (inertiaRafRef.current === null) {
          exactScrollRef.current = el.scrollTop;
          lastFrameTsRef.current = performance.now();
        }
        velocityRef.current = 0;
        overscrollRawRef.current = edge === 'top' ? -44 : 44;
        bumpScrollIndicator();
        if (inertiaRafRef.current === null) {
          inertiaRafRef.current = window.requestAnimationFrame(stepPhysics);
        }
        return;
      }

      // Moving away from wall clears the boundary latch immediately
      if (wallNudgeLatched !== null) {
        wallNudgeLatched = null;
        if (wallLatchTimer !== null) {
          window.clearTimeout(wallLatchTimer);
          wallLatchTimer = null;
        }
      }

      if (inertiaRafRef.current === null) {
        exactScrollRef.current = el.scrollTop;
        lastFrameTsRef.current = performance.now();
      }

      // Impulse scaled for silky Apple-like acceleration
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
      if (inertiaRafRef.current !== null) {
        stopInertiaLoop();
      }
    };

    // Smooth touch top & bottom elastic rubber-band overscroll (Apple UIScrollView gum feel)
    let touchStartX = 0;
    let touchStartY = 0;
    let touchEdge: 'top' | 'bottom' | null = null;
    let touchEngaged = false;

    const onTouchStart = (e: TouchEvent) => {
      if (disableInertiaRef.current || e.touches.length !== 1) return;
      if (desktopOnly && window.innerWidth < 1024) return;
      const maxScroll = el.scrollHeight - el.clientHeight;
      if (maxScroll <= 1) return;
      const atTop = el.scrollTop <= 1;
      const atBottom = el.scrollTop >= maxScroll - 2;
      if ((!atTop || disableTopBounce) && !atBottom) {
        touchEdge = null;
        return;
      }
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
      touchEdge = atTop && !disableTopBounce ? 'top' : atBottom ? 'bottom' : null;
      touchEngaged = false;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!touchEdge || disableInertiaRef.current || e.touches.length !== 1) return;
      const t = e.touches[0];
      const dy = t.clientY - touchStartY;
      const dx = Math.abs(t.clientX - touchStartX);
      const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
      const atTop = el.scrollTop <= 1;
      const atBottom = el.scrollTop >= maxScroll - 2;

      if (!touchEngaged) {
        if (Math.abs(dy) < 5 || dx > Math.abs(dy)) return;
        if (dy > 0 && atTop && !disableTopBounce) {
          touchEdge = 'top';
          touchEngaged = true;
          touchStartY = t.clientY;
        } else if (dy < 0 && atBottom) {
          touchEdge = 'bottom';
          touchEngaged = true;
          touchStartY = t.clientY;
        } else {
          touchEdge = null;
          return;
        }
      }

      if ((touchEdge === 'top' && dy > 0 && atTop) || (touchEdge === 'bottom' && dy < 0 && atBottom)) {
        if (e.cancelable) e.preventDefault();
        // Negate dy so applyRubberBandTransform shifts down for top pull and up for bottom pull
        applyRubberBandTransform(-dy * 1.15, el.clientHeight, false);
      } else {
        touchEngaged = false;
        touchEdge = null;
        applyRubberBandTransform(0, el.clientHeight, false);
      }
    };

    const onTouchEnd = () => {
      if (touchEngaged) {
        applyRubberBandTransform(0, el.clientHeight, true);
      }
      touchEngaged = false;
      touchEdge = null;
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('pointerdown', onPointerDown, { passive: true });
    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('touchcancel', onTouchEnd, { passive: true });
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
      if (wallLatchTimer !== null) {
        window.clearTimeout(wallLatchTimer);
        wallLatchTimer = null;
      }
      stopInertiaLoop();
    };
  }, [
    viewportRef,
    desktopOnly,
    containOverscroll,
    disableTopBounce,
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

  const handleThumbPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const viewport = viewportRef.current;
    const track = e.currentTarget;
    const thumb = thumbRef.current;
    if (!viewport || !thumb || viewport.scrollHeight <= viewport.clientHeight + 2) return;

    const trackRect = track.getBoundingClientRect();
    const thumbRect = thumb.getBoundingClientRect();
    const trackHeight = trackRect.height;
    const thumbHeight = thumbRect.height;
    const maxTravel = Math.max(1, trackHeight - thumbHeight);
    const currentThumbTop = (viewport.scrollTop / Math.max(1, viewport.scrollHeight - viewport.clientHeight)) * maxTravel;
    const pointerY = e.clientY - trackRect.top;
    const onThumb = pointerY >= currentThumbTop && pointerY <= currentThumbTop + thumbHeight;
    const offsetY = onThumb ? pointerY - currentThumbTop : thumbHeight / 2;

    if (!onThumb) {
      const targetTop = Math.max(0, Math.min(maxTravel, pointerY - offsetY));
      viewport.scrollTop = (targetTop / maxTravel) * (viewport.scrollHeight - viewport.clientHeight);
    }

    e.preventDefault();
    e.stopPropagation();
    track.setPointerCapture(e.pointerId);
    thumbDragRef.current = {
      pointerId: e.pointerId,
      startY: e.clientY,
      offsetY,
      trackHeight,
      thumbHeight,
    };
    setIsScrolling(true);
    syncThumbGeometry();
  };

  const handleThumbPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = thumbDragRef.current;
    const viewport = viewportRef.current;
    if (!drag || !viewport || drag.pointerId !== e.pointerId) return;
    const track = e.currentTarget;
    const trackRect = track.getBoundingClientRect();
    const maxTravel = Math.max(1, drag.trackHeight - drag.thumbHeight);
    const thumbTop = Math.max(0, Math.min(maxTravel, e.clientY - trackRect.top - drag.offsetY));
    const ratio = thumbTop / maxTravel;
    viewport.scrollTop = ratio * Math.max(0, viewport.scrollHeight - viewport.clientHeight);
    syncThumbGeometry();
  };

  const handleThumbPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (thumbDragRef.current?.pointerId !== e.pointerId) return;
    thumbDragRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Pointer capture may already have been released by the browser.
    }
    bumpScrollIndicator();
  };

  const handleMouseEnter = () => {
    syncThumbGeometry();
    setIsHovering(true);
  };

  const handleMouseLeave = () => {
    setIsHovering(false);
  };

  // Apply `no-scrollbar` + `overflow-x-hidden` unconditionally so zero native horizontal/vertical scrollbars ever appear
  const scrollClasses = desktopOnly
    ? `w-full overflow-x-hidden lg:h-full lg:overflow-y-auto no-scrollbar apple-inertial-scroll ${containOverscroll ? 'lg:overscroll-contain' : ''}`
    : `w-full h-full overflow-x-hidden overflow-y-auto no-scrollbar apple-inertial-scroll ${containOverscroll ? 'overscroll-contain' : ''}`;

  const thumbOpacityClass = !hasOverflow
    ? 'opacity-0'
    : isScrolling
      ? 'opacity-[0.76]'
      : isHovering
        ? 'opacity-[0.36]'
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
          className={`w-full min-w-0 ${viewportClassName}`}
        >
          {children}
        </div>
      </div>

      {/* Zero-displacement external floating vertical thumb outside the card column width */}
      <div
        aria-label="Drag to scroll channel list"
        onPointerDown={handleThumbPointerDown}
        onPointerMove={handleThumbPointerMove}
        onPointerUp={handleThumbPointerUp}
        onPointerCancel={handleThumbPointerUp}
        className={`${desktopOnly ? 'hidden lg:block' : ''} absolute top-1.5 bottom-1.5 ${thumbRightClass} w-[12px] z-30 transition-opacity duration-300 ease-out ${thumbOpacityClass} cursor-ns-resize touch-none`}
      >
        <div
          ref={thumbRef}
          className="w-[4px] mx-auto rounded-full bg-[var(--text-secondary)] hover:bg-[var(--text-primary)] shadow-[0_0_3px_rgba(0,0,0,0.18)] will-change-transform"
          style={{ height: 30, transform: 'translate3d(0, 0, 0)' }}
        />
      </div>
    </div>
  );
};
