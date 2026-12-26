import React, { useEffect, useRef, useState } from 'react';

interface LiquidSwitchProps {
  checked: boolean;
  onChange?: (next: boolean) => void;
  label?: string;
  disabled?: boolean;
  size?: 'sm' | 'md';
  asSpan?: boolean;
  stopPropagation?: boolean;
}

/**
 * Unified AD Rusty liquid-motion switch:
 * - Darker rich orange gradient track when ON + subtle bevel sheen (matches button craft, never overly shiny)
 * - Liquid droplet thumb that smoothly stretches and springs between states
 */
export const LiquidSwitch: React.FC<LiquidSwitchProps> = ({
  checked,
  onChange,
  label,
  disabled = false,
  size = 'md',
  asSpan = false,
  stopPropagation = false,
}) => {
  const [stretching, setStretching] = useState(false);
  const prevRef = useRef(checked);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (prevRef.current !== checked) {
      prevRef.current = checked;
      setStretching(true);
      if (timerRef.current) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setStretching(false), 210);
    }
  }, [checked]);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  const isSm = size === 'sm';
  const trackSize = isSm ? 'h-[22px] w-[42px]' : 'h-[24px] w-[46px]';
  const thumbBase = isSm ? 'h-[16px] top-[3px]' : 'h-[18px] top-[3px]';
  const thumbWidth = stretching ? (isSm ? 'w-[22px]' : 'w-[24px]') : isSm ? 'w-[16px]' : 'w-[18px]';
  const thumbPos = checked
    ? stretching
      ? isSm
        ? 'left-[17px]'
        : 'left-[19px]'
      : isSm
        ? 'left-[23px]'
        : 'left-[25px]'
    : 'left-[3px]';

  const trackClass = `relative inline-flex ${trackSize} shrink-0 items-center rounded-full select-none transition-all duration-250 overflow-hidden ${
    checked
      ? 'bg-gradient-to-br from-[#9A3412] via-[#C2410C] to-[#EA580C] shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_2px_8px_-2px_rgba(194,65,12,0.5)]'
      : 'bg-zinc-500/28 border border-white/[0.07] shadow-[inset_0_1px_2px_rgba(0,0,0,0.28)]'
  } ${disabled ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'}`;

  const inner = (
    <>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/15 to-transparent"
      />
      <span
        className={`pointer-events-none absolute ${thumbBase} ${thumbWidth} ${thumbPos} rounded-full bg-white shadow-[0_1px_4px_rgba(0,0,0,0.35)] transition-[left,width] duration-[280ms] ease-[cubic-bezier(0.34,1.56,0.64,1)]`}
      />
    </>
  );

  if (asSpan) {
    return <span className={trackClass}>{inner}</span>;
  }

  return (
    <button
      type="button"
      role="switch"
      disabled={disabled}
      aria-checked={checked}
      aria-label={label}
      onClick={(e) => {
        if (stopPropagation) e.stopPropagation();
        onChange?.(!checked);
      }}
      className={trackClass}
    >
      {inner}
    </button>
  );
};
