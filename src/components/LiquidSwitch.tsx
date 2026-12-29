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
 * - Uniform 44x24 track everywhere so switches never mismatch sizes
 * - Smooth compositor-only thumb glide + subtle size step (smaller off, fuller on)
 * - Perfectly centered vertically in both states, matte accent track
 */
export const LiquidSwitch: React.FC<LiquidSwitchProps> = ({
  checked,
  onChange,
  label,
  disabled = false,
  asSpan = false,
  stopPropagation = false,
}) => {
  const trackClass = `relative inline-flex h-[24px] w-[44px] shrink-0 items-center rounded-full select-none outline-none focus:outline-none focus-visible:outline-none ring-0 focus:ring-0 [-webkit-tap-highlight-color:transparent] transition-colors duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
    checked ? 'bg-[var(--accent-switch-bg)]' : 'bg-slate-400/24'
  } ${disabled ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'}`;

  const inner = (
    <span
      data-state={checked ? 'on' : 'off'}
      className="liquid-switch-thumb pointer-events-none absolute left-0 top-1/2 rounded-full bg-[#F8FAFC] shadow-[0_1px_2px_rgba(0,0,0,0.22)] transition-[transform,width,height] duration-[220ms] ease-[cubic-bezier(0.32,1.2,0.5,1)]"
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
