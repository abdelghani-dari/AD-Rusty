import React from 'react';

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
 * Unified AD Rusty toggle switch:
 * - Vertically centered thumb in both ON & OFF states (uses inset ring instead of border)
 * - Clean matte warm orange track when ON (no glossy highlight, zero focus/tap outline)
 * - Instant zero-lag CSS spring transition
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
  const isSm = size === 'sm';
  const trackSize = isSm ? 'h-[24px] w-[44px]' : 'h-[28px] w-[50px]';
  const thumbSize = isSm ? 'h-[18px] w-[18px]' : 'h-[22px] w-[22px]';
  const thumbPos = checked
    ? isSm
      ? 'left-[23px]'
      : 'left-[25px]'
    : 'left-[3px]';

  const trackClass = `relative inline-flex ${trackSize} shrink-0 items-center rounded-full select-none outline-none focus:outline-none focus-visible:outline-none ring-0 focus:ring-0 [-webkit-tap-highlight-color:transparent] transition-colors duration-200 ease-out active:scale-[0.97] ${
    checked
      ? 'bg-[#D9531E] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.08)]'
      : 'bg-zinc-500/32 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.09)]'
  } ${disabled ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'}`;

  const inner = (
    <span
      className={`pointer-events-none absolute top-1/2 -translate-y-1/2 ${thumbSize} ${thumbPos} rounded-full bg-white shadow-[0_1px_3px_rgba(0,0,0,0.35)] transition-[left] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]`}
    />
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
