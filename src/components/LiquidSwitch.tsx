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
 * Unified AD Rusty liquid-motion switch:
 * - Pure-CSS liquid droplet stretch animation (zero JS lag)
 * - Perfectly centered thumb (3px top/bottom margin inside 28px/24px track)
 * - Lower matte warm orange tone, zero white shine, zero focus/tap outline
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
  const thumbD = isSm ? 18 : 22;
  const thumbSize = isSm ? 'h-[18px]' : 'h-[22px]';
  const thumbPos = checked
    ? isSm
      ? 'left-[23px]'
      : 'left-[25px]'
    : 'left-[3px]';

  const trackClass = `relative inline-flex ${trackSize} shrink-0 items-center rounded-full select-none outline-none focus:outline-none focus-visible:outline-none ring-0 focus:ring-0 [-webkit-tap-highlight-color:transparent] transition-colors duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] ${
    checked
      ? 'bg-[var(--accent-switch-bg)]'
      : 'bg-slate-400/26'
  } ${disabled ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'}`;

  const inner = (
    <span
      data-state={checked ? 'on' : 'off'}
      style={{ '--thumb-d': `${thumbD}px` } as React.CSSProperties}
      className={`liquid-switch-thumb pointer-events-none absolute top-[3px] ${thumbSize} ${thumbPos} rounded-full bg-[#F8FAFC] shadow-[0_1px_2px_rgba(0,0,0,0.22)] transition-[left] duration-[240ms] ease-[cubic-bezier(0.34,1.32,0.52,1)]`}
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
