import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { useBackHandler } from '../hooks/useBackStack';
import { BrandLogo } from './BrandLogo';
import { RustButton } from './RustButton';

const WALKTHROUGH_KEY = 'ad_rusty_walkthrough_done_v1';

interface LaunchOnboardingProps {
  forceWalkthrough?: boolean;
  onWalkthroughFinished?: () => void;
}

const STEPS = [
  {
    kicker: 'Local & Encrypted',
    title: 'Pair Once. Stay Private.',
    body: 'Link your PC and phone directly on your local Wi-Fi with zero cloud storage, end-to-end encryption, and a 6-digit security code.',
    artwork: '/src/assets/images/art_proximity_lock_1797975146680.jpg',
    tint: 'from-[#EA580C]/22 via-[#141010]/72 to-[#08080C]',
  },
  {
    kicker: 'Instant Sync',
    title: 'Messages, Media & Clipboard',
    body: 'Stream original-quality photos and files with real-time progress rings, and sync your clipboard seamlessly between devices.',
    artwork: '/src/assets/images/art_messages_rust_1797972792678.jpg',
    tint: 'from-[#D97706]/20 via-[#121218]/72 to-[#08080C]',
  },
  {
    kicker: 'Full Control',
    title: 'Mirror, Browse & Control',
    body: 'Stream and control your PC screen in real time, explore remote folders on demand, and customize your Home layout with drag and resize.',
    artwork: '/src/assets/images/art_mirror_screen_1797972790767.jpg',
    tint: 'from-[#4F46E5]/22 via-[#101220]/72 to-[#08080C]',
  },
];

export const LaunchOnboarding: React.FC<LaunchOnboardingProps> = ({
  forceWalkthrough = false,
  onWalkthroughFinished,
}) => {
  const [stage, setStage] = useState<'splash' | 'exiting' | 'walkthrough' | 'done'>('splash');
  const [stepIdx, setStepIdx] = useState(0);
  const [dragOffsetX, setDragOffsetX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const gestureRef = useRef<{
    active: boolean;
    lockedAxis: 'x' | 'y' | null;
    startX: number;
    startY: number;
    startTime: number;
    lastDx: number;
  }>({
    active: false,
    lockedAxis: null,
    startX: 0,
    startY: 0,
    startTime: 0,
    lastDx: 0,
  });

  useEffect(() => {
    if (forceWalkthrough) {
      setStepIdx(0);
      setDragOffsetX(0);
      setIsDragging(false);
      setStage('walkthrough');
      return;
    }

    // Fast, crisp single-screen launch reveal (~640ms total, zero lag)
    const exitTimer = window.setTimeout(() => {
      setStage('exiting');
    }, 460);

    const doneTimer = window.setTimeout(() => {
      let seen = false;
      try {
        seen = localStorage.getItem(WALKTHROUGH_KEY) === '1';
      } catch {
        // Ignore storage errors
      }
      setStage(seen ? 'done' : 'walkthrough');
    }, 660);

    return () => {
      window.clearTimeout(exitTimer);
      window.clearTimeout(doneTimer);
    };
  }, [forceWalkthrough]);

  const finishWalkthrough = useCallback(() => {
    try {
      localStorage.setItem(WALKTHROUGH_KEY, '1');
    } catch {
      // Ignore
    }
    setStage('done');
    onWalkthroughFinished?.();
  }, [onWalkthroughFinished]);

  useBackHandler(stage === 'walkthrough', finishWalkthrough);

  // Keyboard arrow navigation on desktop
  useEffect(() => {
    if (stage !== 'walkthrough') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') {
        setStepIdx((i) => Math.min(STEPS.length - 1, i + 1));
      } else if (e.key === 'ArrowLeft') {
        setStepIdx((i) => Math.max(0, i - 1));
      } else if (e.key === 'Escape') {
        finishWalkthrough();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [stage, finishWalkthrough]);

  const beginSwipe = useCallback((clientX: number, clientY: number) => {
    gestureRef.current = {
      active: true,
      lockedAxis: null,
      startX: clientX,
      startY: clientY,
      startTime: performance.now(),
      lastDx: 0,
    };
  }, []);

  const moveSwipe = useCallback(
    (clientX: number, clientY: number, preventScroll?: () => void) => {
      const g = gestureRef.current;
      if (!g.active) return;

      const rawDx = clientX - g.startX;
      const rawDy = clientY - g.startY;

      if (!g.lockedAxis) {
        if (Math.abs(rawDx) < 6 && Math.abs(rawDy) < 6) return;
        g.lockedAxis = Math.abs(rawDx) >= Math.abs(rawDy) ? 'x' : 'y';
        if (g.lockedAxis === 'x') setIsDragging(true);
      }

      if (g.lockedAxis !== 'x') return;
      preventScroll?.();

      // Gentle rubber-band resistance past first / last slide
      const atStartDraggingRight = stepIdx === 0 && rawDx > 0;
      const atEndDraggingLeft = stepIdx === STEPS.length - 1 && rawDx < 0;
      const dampedDx = atStartDraggingRight || atEndDraggingLeft ? rawDx * 0.26 : rawDx;

      g.lastDx = rawDx;
      setDragOffsetX(dampedDx);
    },
    [stepIdx]
  );

  const endSwipe = useCallback(() => {
    const g = gestureRef.current;
    if (!g.active) return;
    g.active = false;

    const dx = g.lastDx;
    const elapsed = Math.max(1, performance.now() - g.startTime);
    const width = stageRef.current?.clientWidth || window.innerWidth || 360;
    const isQuickFlick = elapsed < 280 && Math.abs(dx) > 32;
    const passedDistance = Math.abs(dx) > width * 0.2;

    if (g.lockedAxis === 'x' && (isQuickFlick || passedDistance)) {
      if (dx < 0 && stepIdx < STEPS.length - 1) {
        setStepIdx((i) => i + 1);
      } else if (dx > 0 && stepIdx > 0) {
        setStepIdx((i) => i - 1);
      }
    }

    g.lockedAxis = null;
    g.lastDx = 0;
    setIsDragging(false);
    setDragOffsetX(0);
  }, [stepIdx]);

  // Native non-passive touch listeners so mobile WebView lets horizontal slide track 1:1 with finger
  useEffect(() => {
    if (stage !== 'walkthrough') return;
    const el = stageRef.current;
    if (!el) return;

    const onTouchStart = (e: TouchEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('button, a')) return;
      const t = e.touches[0];
      if (!t) return;
      beginSwipe(t.clientX, t.clientY);
    };
    const onTouchMove = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!t) return;
      moveSwipe(t.clientX, t.clientY, () => {
        if (e.cancelable) e.preventDefault();
      });
    };
    const onTouchEnd = () => endSwipe();

    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('touchcancel', onTouchEnd, { passive: true });
    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [stage, beginSwipe, moveSwipe, endSwipe]);

  if (stage === 'done') return null;

  if (stage === 'splash' || stage === 'exiting') {
    return (
      <div
        aria-label="Opening AD Rusty"
        className={`fixed inset-0 z-[100] bg-[#08080C] flex flex-col items-center justify-center select-none overflow-hidden transition-opacity duration-200 ${
          stage === 'exiting' ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`}
      >
        {/* Darkened editorial layer — zero bright glow, zero spinner */}
        <img
          src="/src/assets/images/art_settings_dials_1797975147031.jpg"
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          className="pointer-events-none absolute inset-0 w-full h-full object-cover opacity-[0.16] scale-105"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#08080C]/80 via-[#08080C]/88 to-[#08080C]"
        />

        {/* Crisp GPU-only SVG Emblem Reveal */}
        <div className="relative z-10 flex flex-col items-center animate-launch-mark">
          <BrandLogo size={76} animated forceLight />
          <span className="mt-4 font-display font-bold text-[19px] tracking-tight text-white animate-splash-wordmark">
            AD Rusty
          </span>
        </div>
      </div>
    );
  }

  const isLast = stepIdx === STEPS.length - 1;

  return (
    <div
      ref={stageRef}
      role="dialog"
      aria-modal="true"
      aria-label="Welcome to AD Rusty"
      onMouseDown={(e) => {
        if ((e.target as HTMLElement | null)?.closest('button, a')) return;
        beginSwipe(e.clientX, e.clientY);
      }}
      onMouseMove={(e) => {
        if (!gestureRef.current.active) return;
        moveSwipe(e.clientX, e.clientY);
      }}
      onMouseUp={endSwipe}
      onMouseLeave={endSwipe}
      className="fixed inset-0 z-[95] bg-[#08080C] text-white overflow-hidden animate-backdrop no-mobile-select cursor-grab active:cursor-grabbing"
    >
      {/* Full-Screen Horizontal Sliding Carousel Track (Next slides in from right, Prev from left) */}
      <div
        style={{
          transform: `translate3d(calc(${-stepIdx * 100}% + ${dragOffsetX}px), 0, 0)`,
          transition: isDragging ? 'none' : 'transform 380ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
        className="flex w-full h-full will-change-transform"
      >
        {STEPS.map((slide) => (
          <section
            key={slide.title}
            className="relative w-full h-full shrink-0 flex flex-col justify-end overflow-hidden"
          >
            {/* Full-bleed atmospheric artwork per slide */}
            <div className="pointer-events-none absolute inset-0 z-0">
              <img
                src={slide.artwork}
                alt=""
                draggable={false}
                referrerPolicy="no-referrer"
                className="w-full h-[64%] object-cover object-center opacity-[0.72]"
              />
              <div className={`absolute inset-0 bg-gradient-to-b ${slide.tint}`} />
              <div className="absolute inset-x-0 bottom-0 h-[58%] bg-gradient-to-t from-[#08080C] via-[#08080C]/92 to-transparent" />
            </div>

            {/* Clean Editorial Copy positioned cleanly above pinned bottom controls */}
            <div className="relative z-10 w-full max-w-lg mx-auto px-6 sm:px-10 pb-[calc(7.25rem+env(safe-area-inset-bottom))] space-y-2.5">
              <p className="text-[13px] font-medium text-white/45 tracking-normal">
                {slide.kicker}
              </p>
              <h2 className="font-display text-[30px] sm:text-[36px] font-bold tracking-tight leading-[1.1] text-white">
                {slide.title}
              </h2>
              <p className="text-[14px] leading-relaxed text-zinc-300/85 max-w-md pt-0.5">
                {slide.body}
              </p>
            </div>
          </section>
        ))}
      </div>

      {/* Pinned Top Bar */}
      <header className="pointer-events-none absolute top-0 inset-x-0 z-20 mobile-status-safe-top">
        <div className="max-w-2xl w-full mx-auto h-16 px-6 sm:px-10 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <BrandLogo size={28} forceLight />
            <span className="font-display font-bold text-sm tracking-tight text-white">
              AD Rusty
            </span>
          </div>
          <button
            type="button"
            onClick={finishWalkthrough}
            className="pointer-events-auto h-9 px-3.5 rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-xs font-medium text-white transition-colors"
          >
            Skip
          </button>
        </div>
      </header>

      {/* Pinned Bottom Navigation Controls */}
      <div className="pointer-events-none absolute bottom-0 inset-x-0 z-20">
        <div className="w-full max-w-lg mx-auto px-6 sm:px-10 pb-[calc(2rem+env(safe-area-inset-bottom))] flex items-center justify-between gap-4">
          <div className="pointer-events-auto flex items-center gap-2">
            {STEPS.map((_, idx) => (
              <button
                key={idx}
                type="button"
                aria-label={`Slide ${idx + 1}`}
                onClick={() => setStepIdx(idx)}
                className={`h-1.5 rounded-full transition-all duration-300 ${
                  idx === stepIdx ? 'w-8 bg-[var(--accent-core)]' : 'w-2 bg-white/25 hover:bg-white/40'
                }`}
              />
            ))}
          </div>

          <div className="pointer-events-auto">
            <RustButton
              variant="primary"
              size="lg"
              onClick={() => {
                if (isLast) finishWalkthrough();
                else setStepIdx((i) => i + 1);
              }}
              className="min-w-[148px]"
            >
              {isLast ? 'Get Started' : 'Next'}
              <ArrowRight className="w-4 h-4" />
            </RustButton>
          </div>
        </div>
      </div>
    </div>
  );
};
