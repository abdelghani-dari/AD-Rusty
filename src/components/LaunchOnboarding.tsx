import React, { useEffect, useState } from 'react';
import { ArrowRight, Clipboard, QrCode, ShieldCheck, SlidersHorizontal } from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { RustButton } from './RustButton';

const WALKTHROUGH_KEY = 'ad_rusty_walkthrough_done_v1';

interface LaunchOnboardingProps {
  forceWalkthrough?: boolean;
  onWalkthroughFinished?: () => void;
}

const STEPS = [
  {
    icon: ShieldCheck,
    title: 'Zero-Cloud Encrypted Pairing',
    body: 'Scan your PC QR code and verify the 6-digit password. Every message, file, and clipboard item is AES-256-GCM end-to-end encrypted.',
  },
  {
    icon: Clipboard,
    title: 'Realtime Media & Live Clipboard',
    body: 'Send HD photos, videos, and files with live progress rings, quoted replies, Telegram-style deletion, and instant PC ↔ Phone clipboard sync.',
  },
  {
    icon: SlidersHorizontal,
    title: 'Desktop Control & Phone Mirror',
    body: 'Use your phone as a 120 Hz touchpad, control per-app Windows audio, launch desktop apps, browse folders, and float your phone screen.',
  },
];

export const LaunchOnboarding: React.FC<LaunchOnboardingProps> = ({
  forceWalkthrough = false,
  onWalkthroughFinished,
}) => {
  const [stage, setStage] = useState<'splash' | 'walkthrough' | 'done'>('splash');
  const [stepIdx, setStepIdx] = useState(0);

  useEffect(() => {
    if (forceWalkthrough) {
      setStepIdx(0);
      setStage('walkthrough');
      return;
    }

    const timer = window.setTimeout(() => {
      let seen = false;
      try {
        seen = localStorage.getItem(WALKTHROUGH_KEY) === '1';
      } catch {
        // Ignore storage errors
      }
      setStage(seen ? 'done' : 'walkthrough');
    }, 860);

    return () => window.clearTimeout(timer);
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

  if (stage === 'done') return null;

  if (stage === 'splash') {
    return (
      <div
        aria-label="Loading AD Rusty"
        className="fixed inset-0 z-[100] bg-[#09090B] flex flex-col items-center justify-center select-none"
      >
        <div className="relative flex flex-col items-center animate-logo-reveal">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -inset-12 rounded-full bg-[#EA580C]/15 blur-3xl"
          />
          <BrandLogo size={76} className="relative" />
          <span className="mt-4 font-display font-bold text-xl tracking-tight text-white">
            AD Rusty
          </span>
        </div>
      </div>
    );
  }

  const current = STEPS[stepIdx];
  const Icon = current.icon;
  const isLast = stepIdx === STEPS.length - 1;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Welcome to AD Rusty"
      className="fixed inset-0 z-[95] bg-[#09090B]/95 backdrop-blur-md flex items-center justify-center p-5 animate-backdrop no-mobile-select"
    >
      <div className="w-full max-w-sm rounded-3xl surface-elevated border border-white/[0.08] p-6 sm:p-7 flex flex-col justify-between min-h-[380px] shadow-[0_32px_90px_rgba(0,0,0,0.85)] animate-sheet-up">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <BrandLogo size={26} />
            <span className="font-display font-bold text-sm text-white">AD Rusty</span>
          </div>
          <button
            type="button"
            onClick={finishWalkthrough}
            className="text-xs font-medium text-zinc-500 hover:text-zinc-200 transition-colors px-2 py-1"
          >
            Skip
          </button>
        </div>

        <div className="my-6 flex flex-col items-center text-center space-y-4">
          <div className="w-16 h-16 rounded-2xl bg-[#18181F] border border-white/[0.07] flex items-center justify-center relative">
            <Icon className="w-7 h-7 text-[#EA580C]" strokeWidth={1.8} />
            {stepIdx === 0 && (
              <QrCode className="w-3.5 h-3.5 text-zinc-400 absolute bottom-2 right-2" />
            )}
          </div>

          <h2 className="text-lg font-semibold text-white tracking-tight">
            {current.title}
          </h2>
          <p className="text-xs leading-relaxed text-zinc-400 max-w-[290px]">
            {current.body}
          </p>
        </div>

        <div className="space-y-4">
          <div className="flex items-center justify-center gap-2">
            {STEPS.map((_, idx) => (
              <button
                key={idx}
                type="button"
                aria-label={`Step ${idx + 1}`}
                onClick={() => setStepIdx(idx)}
                className={`h-1.5 rounded-full transition-all ${
                  idx === stepIdx ? 'w-7 bg-[#EA580C]' : 'w-2 bg-white/[0.14]'
                }`}
              />
            ))}
          </div>

          <RustButton
            variant="primary"
            size="lg"
            fullWidth
            onClick={() => {
              if (isLast) finishWalkthrough();
              else setStepIdx((i) => i + 1);
            }}
          >
            {isLast ? 'Get Started' : 'Continue'}
            <ArrowRight className="w-4 h-4" />
          </RustButton>
        </div>
      </div>
    </div>
  );
};
