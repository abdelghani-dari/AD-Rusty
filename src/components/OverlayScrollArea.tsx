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
  /** Horizontal offset class for the floating thumb track (defaults to clean right gutter) */
  thumbRightClass?: string;
}

/**
 * Single auto-hiding overlay scroll container.
 * Completely suppresses native scrollbars on Desktop Web and Desktop WebView2/Tauri
 * so content width never shifts, and renders one floating translucent thumb in a
 * clean right-side gutter only while scrolling (fading out after 1s of inactivity).
 */
export const OverlayScrollArea: React.FC<OverlayScrollAreaProps> = ({
  children,
  className = '',
  viewportClassName = '',
  containOverscroll = true,
  desktopOnly = false,
  scrollRef: externalRef,
  idleHideMs = 1000,
  thumbRightClass = 'right-[1px]',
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
    const thumbHeight = Math.max(30, Math.round((clientHeight / scrollHeight) * trackHeight));
    const maxTravel = Math.max(0, trackHeight - thumbHeight);
    const offsetY = Math.round((scrollTop / maxScroll) * maxTravel);

    thumb.style.opacity = '1';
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

  // Apply `no-scrollbar` unconditionally (Tailwind v4 does not generate responsive variants for plain CSS classes)
  const scrollClasses = desktopOnly
    ? `w-full lg:h-full lg:overflow-y-auto no-scrollbar ${containOverscroll ? 'lg:overscroll-contain' : ''}`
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

      {/* Single floating overlay scrollbar thumb positioned in a clean right gutter (visible only while scrolling, fades after 1s) */}
      <div
        aria-hidden="true"
        className={`${desktopOnly ? 'hidden lg:block' : ''} pointer-events-none absolute top-2 bottom-2 ${thumbRightClass} w-[4px] z-30 transition-opacity duration-300 ease-out ${
          thumbVisible ? 'opacity-100' : 'opacity-0'
        }`}
      >
        <div
          ref={thumbRef}
          className="w-full rounded-full bg-[var(--text-muted)]/50 will-change-transform"
          style={{ height: 32, transform: 'translate3d(0, 0, 0)' }}
        />
      </div>
    </div>
  );
};
