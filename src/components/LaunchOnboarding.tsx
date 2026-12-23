import React, { useEffect, useRef, useState } from 'react';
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
    eyebrow: '01 · Local & Encrypted',
    title: 'Pair Once. Stay Private.',
    body: 'Link your PC and phone directly on your local Wi-Fi with zero cloud storage, end-to-end encryption, and a 6-digit security code.',
    artwork: '/src/assets/images/art_proximity_lock_1797975146680.jpg',
    tint: 'from-[#EA580C]/25 via-[#141010]/70 to-[#08080C]',
  },
  {
    eyebrow: '02 · Instant Sync',
    title: 'Messages, Media & Clipboard',
    body: 'Stream original-quality photos and files with real-time progress rings, and sync your clipboard seamlessly between devices.',
    artwork: '/src/assets/images/art_messages_rust_1797972792678.jpg',
    tint: 'from-[#D97706]/22 via-[#121218]/70 to-[#08080C]',
  },
  {
    eyebrow: '03 · Full Control',
    title: 'Mirror, Browse & Control',
    body: 'Stream and control your PC screen in real time, explore remote folders on demand, and customize your Home layout with drag and resize.',
    artwork: '/src/assets/images/art_mirror_screen_1797972790767.jpg',
    tint: 'from-[#4F46E5]/25 via-[#101220]/70 to-[#08080C]',
  },
];

export const LaunchOnboarding: React.FC<LaunchOnboardingProps> = ({
  forceWalkthrough = false,
  onWalkthroughFinished,
}) => {
  const [stage, setStage] = useState<'splash' | 'exiting' | 'walkthrough' | 'done'>('splash');
  const [stepIdx, setStepIdx] = useState(0);
  const swipeStartXRef = useRef<number | null>(null);

  useEffect(() => {
    if (forceWalkthrough) {
      setStepIdx(0);
      setStage('walkthrough');
      return;
    }

    const exitTimer = window.setTimeout(() => {
      setStage('exiting');
    }, 880);

    const doneTimer = window.setTimeout(() => {
      let seen = false;
      try {
        seen = localStorage.getItem(WALKTHROUGH_KEY) === '1';
      } catch {
        // Ignore storage errors
      }
      setStage(seen ? 'done' : 'walkthrough');
    }, 1100);

    return () => {
      window.clearTimeout(exitTimer);
      window.clearTimeout(doneTimer);
    };
  }, [forceWalkthrough]);

  const finishWalkthrough = () => {
    try {
      localStorage.setItem(WALKTHROUGH_KEY, '1');
    } catch {
      // Ignore
    }
    setStage('done');
    onWalkthroughFinished?.();
  };

  useBackHandler(stage === 'walkthrough', finishWalkthrough);

  if (stage === 'done') return null;

  if (stage === 'splash' || stage === 'exiting') {
    return (
      <div
        aria-label="Loading AD Rusty"
        className={`fixed inset-0 z-[100] app-canvas flex flex-col items-center justify-center select-none overflow-hidden transition-opacity duration-200 ${
          stage === 'exiting' ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`}
      >
        <div className="relative flex flex-col items-center">
          {/* Precision kinetic orbital ring */}
          <div className="relative w-28 h-28 flex items-center justify-center">
            <svg
              viewBox="0 0 112 112"
              className="absolute inset-0 w-full h-full animate-splash-ring"
              aria-hidden="true"
            >
              <circle
                cx="56"
                cy="56"
                r="50"
                fill="none"
                stroke="var(--border-hairline)"
                strokeWidth="1.2"
              />
              <circle
                cx="56"
                cy="56"
                r="50"
                fill="none"
                stroke="#EA580C"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeDasharray="68 250"
                className="opacity-85"
              />
            </svg>

            {/* Kinetic Staggered A + D Emblem */}
            <div className="relative overflow-hidden rounded-2xl p-2">
              <BrandLogo size={72} animated className="relative z-10" />
              {/* Diagonal crisp metallic sheen pass */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 z-20 animate-splash-sheen"
                style={{
                  background:
                    'linear-gradient(112deg, transparent 28%, rgba(255,255,255,0.28) 50%, transparent 72%)',
                }}
              />
            </div>
          </div>

          <div className="mt-5 flex flex-col items-center animate-splash-wordmark">
            <span className="font-display font-bold text-[20px] tracking-tight text-[var(--text-primary)]">
              AD Rusty
            </span>
            <span className="mt-1 text-[10.5px] font-mono uppercase tracking-[0.26em] text-[var(--text-muted)]">
              Direct LAN Companion
            </span>
          </div>
        </div>
      </div>
    );
  }

  const current = STEPS[stepIdx];
  const isLast = stepIdx === STEPS.length - 1;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Welcome to AD Rusty"
      onPointerDown={(e) => {
        swipeStartXRef.current = e.clientX;
      }}
      onPointerUp={(e) => {
        if (swipeStartXRef.current === null) return;
        const dx = e.clientX - swipeStartXRef.current;
        swipeStartXRef.current = null;
        if (dx < -48 && stepIdx < STEPS.length - 1) setStepIdx((i) => i + 1);
        else if (dx > 48 && stepIdx > 0) setStepIdx((i) => i - 1);
      }}
      className="fixed inset-0 z-[95] bg-[#08080C] text-white flex flex-col justify-between overflow-hidden animate-backdrop no-mobile-select"
    >
      {/* Full-bleed atmospheric editorial artwork background */}
      <div className="pointer-events-none absolute inset-0 z-0">
        <img
          key={current.artwork}
          src={current.artwork}
          alt=""
          referrerPolicy="no-referrer"
          className="w-full h-[64%] object-cover object-center opacity-[0.72] transition-opacity duration-500"
        />
        <div className={`absolute inset-0 bg-gradient-to-b ${current.tint}`} />
        <div className="absolute inset-x-0 bottom-0 h-[58%] bg-gradient-to-t from-[#08080C] via-[#08080C]/92 to-transparent" />
      </div>

      {/* Top Bar */}
      <header className="relative z-10 mobile-status-safe-top max-w-2xl w-full mx-auto">
        <div className="h-16 px-6 sm:px-10 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <BrandLogo size={28} />
            <span className="font-display font-bold text-sm tracking-tight text-white">AD Rusty</span>
          </div>
          <button
            type="button"
            onClick={finishWalkthrough}
            className="h-9 px-3.5 rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-xs font-medium text-white transition-colors"
          >
            Skip
          </button>
        </div>
      </header>

      {/* Bottom Editorial Copy + Navigation Controls */}
      <div className="relative z-10 w-full max-w-lg mx-auto px-6 sm:px-10 pb-[calc(2rem+env(safe-area-inset-bottom))] space-y-7">
        <div key={stepIdx} className="space-y-3 section-transition">
          <p className="text-[11px] font-mono uppercase tracking-[0.18em] text-[#FF8E47]">
            {current.eyebrow}
          </p>
          <h2 className="font-display text-[30px] sm:text-[36px] font-bold tracking-tight leading-[1.1] text-white">
            {current.title}
          </h2>
          <p className="text-[14px] leading-relaxed text-zinc-300/85 max-w-md">
            {current.body}
          </p>
        </div>

        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            {STEPS.map((_, idx) => (
              <button
                key={idx}
                type="button"
                aria-label={`Slide ${idx + 1}`}
                onClick={() => setStepIdx(idx)}
                className={`h-1.5 rounded-full transition-all duration-300 ${
                  idx === stepIdx ? 'w-8 bg-[#EA580C]' : 'w-2 bg-white/25 hover:bg-white/40'
                }`}
              />
            ))}
          </div>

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
  );
};
