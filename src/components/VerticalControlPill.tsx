import React, { useRef } from 'react';

interface VerticalControlPillProps {
  value: number; // 0..100
  onChange: (next: number) => void;
  icon: React.ReactNode;
  onIconClick?: () => void;
  label: string;
  muted?: boolean;
  disabled?: boolean;
  className?: string;
  heightClass?: string;
}

/**
 * Apple Control Center–style wide vertical OS slider pill:
 * - Translucent low-opacity percentage label inside top
 * - Smooth solid fill climbing from bottom to top following touch/pointer 1:1
 * - Crisp icon seated cleanly inside the bottom of the pill
 */
export const VerticalControlPill: React.FC<VerticalControlPillProps> = ({
  value,
  onChange,
  icon,
  onIconClick,
  label,
  muted = false,
  disabled = false,
  className = '',
  heightClass = 'h-40',
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const movedRef = useRef(false);
  const startYRef = useRef(0);

  const clamped = Math.max(0, Math.min(100, Math.round(muted ? 0 : value)));

  const updateFromClientY = (clientY: number) => {
    const el = trackRef.current;
    if (!el || disabled) return;
    const rect = el.getBoundingClientRect();
    const ratio = 1 - (clientY - rect.top) / Math.max(1, rect.height);
    const next = Math.max(0, Math.min(100, Math.round(ratio * 100)));
    onChange(next);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    draggingRef.current = true;
    movedRef.current = false;
    startYRef.current = e.clientY;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
    updateFromClientY(e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current || disabled) return;
    if (Math.abs(e.clientY - startYRef.current) > 4) {
      movedRef.current = true;
    }
    updateFromClientY(e.clientY);
  };

  const handlePointerUp = () => {
    draggingRef.current = false;
  };

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={clamped}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onKeyDown={(e) => {
        if (disabled) return;
        if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
          e.preventDefault();
          onChange(Math.min(100, clamped + 5));
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
          e.preventDefault();
          onChange(Math.max(0, clamped - 5));
        }
      }}
      className={`relative w-[56px] ${heightClass} rounded-[18px] bg-[var(--bg-subtle)] border border-[var(--border-hairline)] overflow-hidden select-none touch-none cursor-ns-resize flex flex-col items-center justify-between py-2.5 transition-opacity ${
        disabled ? 'opacity-45 cursor-not-allowed' : ''
      } ${className}`}
    >
      {/* Dynamic rising liquid level */}
      <div
        aria-hidden="true"
        style={{ height: `${clamped}%` }}
        className="pointer-events-none absolute inset-x-0 bottom-0 bg-[var(--text-primary)]/90 dark:bg-white/88 transition-[height] duration-75 ease-out"
      />

      {/* Low-opacity numeric percentage inside top */}
      <span
        className={`relative z-10 text-[10px] font-mono font-semibold tabular-nums leading-none pointer-events-none transition-colors ${
          clamped >= 84
            ? 'text-[var(--bg-canvas)] opacity-60'
            : 'text-[var(--text-primary)] opacity-45'
        }`}
      >
        {clamped}%
      </span>

      {/* Icon seated cleanly inside bottom */}
      <button
        type="button"
        tabIndex={-1}
        aria-label={onIconClick ? `Toggle ${label}` : label}
        onPointerDown={(e) => {
          if (onIconClick) e.stopPropagation();
        }}
        onClick={(e) => {
          if (onIconClick && !movedRef.current) {
            e.stopPropagation();
            onIconClick();
          }
        }}
        className={`relative z-10 w-8 h-8 rounded-full flex items-center justify-center transition-colors ${
          clamped >= 22
            ? 'text-[var(--bg-canvas)]'
            : 'text-[var(--text-primary)] opacity-80'
        }`}
      >
        {icon}
      </button>
    </div>
  );
};
