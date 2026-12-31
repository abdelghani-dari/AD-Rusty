import React, { useEffect, useRef } from 'react';

export interface HorizontalPillSliderProps {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  muted?: boolean;
  disabled?: boolean;
  label: string;
  insideIcon?: React.ReactNode;
  showInsideValue?: boolean;
  formatValue?: (val: number) => string;
  heightClass?: string;
  className?: string;
  onChange: (next: number) => void;
  onCommit?: (next: number) => void;
}

/**
 * 120fps Zero-Lag Horizontal Tactile Pill Slider:
 * - Drives fill (`scaleX`) and pill thumb directly via DOM refs on pointerMove (zero CSS transition delay, zero React stutter)
 * - Caches track geometry on pointerDown so dragging never triggers layout reflow
 * - Marked `data-no-pull="true"` + `touch-none` so sliding NEVER scrolls or pulls the page on mobile
 */
export const HorizontalPillSlider: React.FC<HorizontalPillSliderProps> = ({
  value,
  min = 0,
  max = 100,
  step = 1,
  muted = false,
  disabled = false,
  label,
  insideIcon,
  showInsideValue = false,
  formatValue,
  heightClass = 'h-[36px]',
  className = '',
  onChange,
  onCommit,
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const fillRef = useRef<HTMLDivElement | null>(null);
  const thumbRef = useRef<HTMLDivElement | null>(null);
  const valueTextRef = useRef<HTMLSpanElement | null>(null);
  const rectRef = useRef<DOMRect | null>(null);
  const draggingRef = useRef(false);
  const latestValRef = useRef(value);
  const commitHoldUntilRef = useRef(0);
  const commitHoldValRef = useRef<number | null>(null);
  const onChangeRef = useRef(onChange);
  const onCommitRef = useRef(onCommit);
  const formatRef = useRef(formatValue);
  onChangeRef.current = onChange;
  onCommitRef.current = onCommit;
  formatRef.current = formatValue;

  const clampAndSnap = (raw: number) => {
    const clamped = Math.max(min, Math.min(max, raw));
    if (step > 0 && step !== 1) {
      const snapped = Math.round((clamped - min) / step) * step + min;
      return Math.max(min, Math.min(max, Number(snapped.toFixed(4))));
    }
    return Math.round(clamped);
  };

  const toRatio = (v: number, isMuted: boolean) => {
    if (isMuted) return 0;
    return Math.max(0, Math.min(1, (v - min) / Math.max(0.0001, max - min)));
  };

  const paintDirect = (v: number, isMuted: boolean, smooth = false) => {
    const ratio = toRatio(v, isMuted);
    const pct = ratio * 100;
    if (fillRef.current) {
      fillRef.current.style.transition = smooth
        ? 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)'
        : 'none';
      fillRef.current.style.transform = `scaleX(${ratio.toFixed(4)})`;
    }
    if (thumbRef.current) {
      thumbRef.current.style.transition = smooth
        ? 'left 220ms cubic-bezier(0.22, 1, 0.36, 1)'
        : 'none';
      thumbRef.current.style.left = `clamp(7px, calc(${pct.toFixed(2)}% - 9px), calc(100% - 12px))`;
    }
    if (valueTextRef.current) {
      valueTextRef.current.textContent = formatRef.current
        ? formatRef.current(v)
        : isMuted
          ? 'Muted'
          : `${Math.round(v)}%`;
    }
  };

  useEffect(() => {
    if (draggingRef.current) return;
    const now = Date.now();
    if (commitHoldValRef.current !== null && now < commitHoldUntilRef.current) {
      if (Math.abs(value - commitHoldValRef.current) <= Math.max(1, step * 1.5)) {
        commitHoldValRef.current = null;
        commitHoldUntilRef.current = 0;
        latestValRef.current = value;
        paintDirect(value, muted, true);
      }
      return;
    }
    commitHoldValRef.current = null;
    latestValRef.current = value;
    paintDirect(value, muted, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, muted, min, max, step]);

  const computeFromClientX = (clientX: number) => {
    const el = trackRef.current;
    if (!el) return latestValRef.current;
    const rect = rectRef.current || el.getBoundingClientRect();
    const t = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    return clampAndSnap(min + t * (max - min));
  };

  const initialRatio = toRatio(value, muted);
  const initialPct = initialRatio * 100;
  const initialText = formatValue
    ? formatValue(value)
    : muted
      ? 'Muted'
      : `${Math.round(value)}%`;

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      data-no-pull="true"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={muted ? min : value}
      aria-disabled={disabled}
      onPointerDown={(e) => {
        if (disabled) return;
        e.stopPropagation();
        const el = trackRef.current;
        rectRef.current = el ? el.getBoundingClientRect() : null;
        draggingRef.current = true;
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Ignore
        }
        const next = computeFromClientX(e.clientX);
        latestValRef.current = next;
        paintDirect(next, false, false);
        onChangeRef.current(next);
      }}
      onPointerMove={(e) => {
        if (!draggingRef.current || disabled) return;
        e.stopPropagation();
        const next = computeFromClientX(e.clientX);
        if (next !== latestValRef.current) {
          latestValRef.current = next;
          paintDirect(next, false, false);
          onChangeRef.current(next);
        }
      }}
      onPointerUp={(e) => {
        if (!draggingRef.current) return;
        e.stopPropagation();
        const next = computeFromClientX(e.clientX);
        latestValRef.current = next;
        commitHoldValRef.current = next;
        commitHoldUntilRef.current = Date.now() + 650;
        paintDirect(next, false, false);
        draggingRef.current = false;
        rectRef.current = null;
        onCommitRef.current?.(next);
        try {
          e.currentTarget.releasePointerCapture(e.pointerId);
        } catch {
          // Ignore
        }
      }}
      onPointerCancel={() => {
        draggingRef.current = false;
        rectRef.current = null;
      }}
      onKeyDown={(e) => {
        if (disabled) return;
        const delta = step * (e.shiftKey ? 5 : 1);
        if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
          e.preventDefault();
          const next = clampAndSnap(latestValRef.current + delta);
          latestValRef.current = next;
          paintDirect(next, false, true);
          onChangeRef.current(next);
          onCommitRef.current?.(next);
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
          e.preventDefault();
          const next = clampAndSnap(latestValRef.current - delta);
          latestValRef.current = next;
          paintDirect(next, false, true);
          onChangeRef.current(next);
          onCommitRef.current?.(next);
        }
      }}
      className={`relative w-full ${heightClass} rounded-[12px] bg-white/[0.065] overflow-hidden select-none touch-none flex items-center ${
        disabled ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'
      } ${className}`}
    >
      {/* Direct GPU-scaled fill (instant, zero transition lag) */}
      <div
        ref={fillRef}
        style={{
          transform: `scaleX(${initialRatio.toFixed(4)})`,
          transformOrigin: 'left center',
        }}
        className={`pointer-events-none absolute inset-0 rounded-[12px] will-change-transform ${
          muted
            ? 'bg-white/[0.06]'
            : 'bg-gradient-to-r from-[var(--accent-btn-bottom)]/80 via-[var(--accent-core)]/80 to-[var(--accent-grad-from)]/90'
        }`}
      />

      {/* Optional subtle inside icon (left) */}
      {insideIcon && (
        <span
          className={`pointer-events-none relative z-10 pl-3 flex items-center justify-center shrink-0 ${
            initialRatio > 0.14 ? 'text-white/85' : 'text-[var(--text-secondary)]/55'
          }`}
        >
          {insideIcon}
        </span>
      )}

      {/* Draggable pill thumb — visibly smaller than track height */}
      <div
        ref={thumbRef}
        style={{ left: `clamp(7px, calc(${initialPct.toFixed(2)}% - 9px), calc(100% - 12px))` }}
        className="pointer-events-none absolute top-1/2 -translate-y-1/2 z-10 w-[4px] h-[16px] rounded-full bg-white/95 shadow-[0_1px_4px_rgba(0,0,0,0.45)] will-change-[left]"
      />

      {/* Optional subtle inside percent readout (right) */}
      {showInsideValue && (
        <span
          ref={valueTextRef}
          className="pointer-events-none relative z-10 ml-auto pr-3 text-[11px] font-semibold tabular-nums text-[var(--text-primary)]/50"
        >
          {initialText}
        </span>
      )}
    </div>
  );
};
