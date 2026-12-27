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
  /** Hide delay after scrolling stops (ms) */
  idleHideMs?: number;
}

/**
 * Zero-width auto-hiding overlay scroll container.
 * Hides native scrollbars completely (0px layout width so cards never shrink or jitter)
 * and renders a thin translucent floating thumb that fades in only while scrolling.
 */
export const OverlayScrollArea: React.FC<OverlayScrollAreaProps> = ({
  children,
  className = '',
  viewportClassName = '',
  containOverscroll = true,
  desktopOnly = false,
  scrollRef: externalRef,
  idleHideMs = 720,
}) => {
  const internalRef = useRef<HTMLDivElement | null>(null);
  const viewportRef = externalRef ?? internalRef;
  const thumbRef = useRef<HTMLDivElement | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);

  const [thumbVisible, setThumbVisible] = useState(false);

  const syncThumbGeometry = useCallback(() => {
    const el = viewportRef.current;
    const thumb = thumbRef.current;
    if (!el || !thumb) return false;

    const { scrollTop, scrollHeight, clientHeight } = el;
    const maxScroll = scrollHeight - clientHeight;
    if (maxScroll <= 2 || clientHeight <= 0) {
      thumb.style.opacity = '0';
      return false;
    }

    const trackPadding = 8;
    const trackHeight = Math.max(24, clientHeight - trackPadding * 2);
    const thumbHeight = Math.max(28, Math.round((clientHeight / scrollHeight) * trackHeight));
    const maxTravel = Math.max(0, trackHeight - thumbHeight);
    const offsetY = Math.round((scrollTop / maxScroll) * maxTravel);

    thumb.style.height = `${thumbHeight}px`;
    thumb.style.transform = `translate3d(0, ${offsetY}px, 0)`;
    return true;
  }, [viewportRef]);

  const handleScroll = useCallback(() => {
    if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      const overflow = syncThumbGeometry();
      if (!overflow) {
        setThumbVisible(false);
        return;
      }
      setThumbVisible(true);
      if (hideTimerRef.current !== null) window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = window.setTimeout(() => {
        setThumbVisible(false);
        hideTimerRef.current = null;
      }, idleHideMs);
    });
  }, [idleHideMs, syncThumbGeometry]);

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
    };
  }, []);

  const scrollClasses = desktopOnly
    ? `w-full lg:h-full lg:overflow-y-auto lg:no-scrollbar ${containOverscroll ? 'lg:overscroll-contain' : ''}`
    : `w-full h-full overflow-y-auto no-scrollbar ${containOverscroll ? 'overscroll-contain' : ''}`;

  return (
    <div className={`relative min-h-0 ${className}`}>
      <div
        ref={viewportRef}
        onScroll={handleScroll}
        className={`${scrollClasses} ${viewportClassName}`}
      >
        {children}
      </div>

      {/* Zero-width floating overlay scrollbar thumb (visible only while actively scrolling) */}
      <div
        aria-hidden="true"
        className={`${desktopOnly ? 'hidden lg:block' : ''} pointer-events-none absolute top-2 bottom-2 right-[3px] w-[3px] z-30 transition-opacity duration-200 ${
          thumbVisible ? 'opacity-100' : 'opacity-0'
        }`}
      >
        <div
          ref={thumbRef}
          className="w-full rounded-full bg-[var(--text-muted)]/45 will-change-transform"
          style={{ height: 32, transform: 'translate3d(0, 0, 0)' }}
        />
      </div>
    </div>
  );
};
