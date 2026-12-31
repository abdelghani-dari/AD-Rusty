import React, { useEffect, useRef, useState } from 'react';

interface VerticalControlPillProps {
  value: number; // 0..100
  onChange: (next: number) => void;
  onCommit?: (next: number) => void;
  icon: React.ReactNode;
  renderIcon?: (filled: boolean) => React.ReactNode;
  onIconClick?: () => void;
  label: string;
  formatValue?: (pct: number) => string;
  muted?: boolean;
  disabled?: boolean;
  tone?: 'accent' | 'neutral';
  className?: string;
  heightClass?: string;
}

/**
 * Lag-free 120fps vertical OS slider control:
 * - Translucent theme fill updated directly via GPU transform: scaleY() (zero reflow / zero parent stutter)
 * - Tinted frosted dark backdrop prevents outer card artwork from bleeding through the track
 * - Caches track geometry on pointerDown so pointerMove never forces layout reads
 */
export const VerticalControlPill: React.FC<VerticalControlPillProps> = ({
  value,
  onChange,
  onCommit,
  icon,
  renderIcon,
  onIconClick,
  label,
  formatValue,
  muted = false,
  disabled = false,
  tone = 'accent',
  className = '',
  heightClass = 'h-40',
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const fillRef = useRef<HTMLDivElement | null>(null);
  const valueTextRef = useRef<HTMLSpanElement | null>(null);
  const dragRectRef = useRef<DOMRect | null>(null);
  const draggingRef = useRef(false);
  const movedRef = useRef(false);
  const iconTapCandidateRef = useRef(false);
  const startYRef = useRef(0);
  const lastEmitAtRef = useRef(0);
  const lastEmittedValRef = useRef<number>(-1);
  const pendingValRef = useRef<number | null>(null);
  const trailingTimerRef = useRef<number | null>(null);
  const latestValRef = useRef<number>(Math.max(0, Math.min(100, Math.round(muted ? 0 : value))));
  const commitHoldUntilRef = useRef(0);
  const commitHoldValRef = useRef<number | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;
  const formatValueRef = useRef(formatValue);
  formatValueRef.current = formatValue;

  const [dragging, setDragging] = useState(false);
  const [localVal, setLocalVal] = useState(() =>
    Math.max(0, Math.min(100, Math.round(muted ? 0 : value)))
  );

  // Sync from external state only when the user is not actively sliding or inside commit-hold window
  useEffect(() => {
    if (draggingRef.current) return;
    const next = Math.max(0, Math.min(100, Math.round(muted ? 0 : value)));
    if (commitHoldValRef.current !== null && Date.now() < commitHoldUntilRef.current) {
      if (Math.abs(next - commitHoldValRef.current) <= 1) {
        commitHoldValRef.current = null;
        commitHoldUntilRef.current = 0;
        latestValRef.current = next;
        setLocalVal(next);
      }
      return;
    }
    commitHoldValRef.current = null;
    latestValRef.current = next;
    setLocalVal(next);
  }, [value, muted]);

  useEffect(() => {
    return () => {
      if (trailingTimerRef.current) window.clearTimeout(trailingTimerRef.current);
    };
  }, []);

  const paintDirectVisual = (pct: number) => {
    if (fillRef.current) {
      fillRef.current.style.transform = `scaleY(${(pct / 100).toFixed(4)})`;
    }
    if (valueTextRef.current) {
      valueTextRef.current.textContent = formatValueRef.current
        ? formatValueRef.current(pct)
        : `${pct}%`;
    }
  };

  const emitThrottled = (next: number, force = false) => {
    if (force) {
      if (trailingTimerRef.current) {
        window.clearTimeout(trailingTimerRef.current);
        trailingTimerRef.current = null;
      }
      pendingValRef.current = null;
      if (next !== lastEmittedValRef.current) {
        lastEmittedValRef.current = next;
        lastEmitAtRef.current = performance.now();
        onChangeRef.current(next);
      }
      return;
    }

    const now = performance.now();
    if (now - lastEmitAtRef.current >= 65) {
      lastEmitAtRef.current = now;
      lastEmittedValRef.current = next;
      pendingValRef.current = null;
      onChangeRef.current(next);
    } else {
      pendingValRef.current = next;
      if (!trailingTimerRef.current) {
        trailingTimerRef.current = window.setTimeout(() => {
          trailingTimerRef.current = null;
          if (pendingValRef.current !== null && pendingValRef.current !== lastEmittedValRef.current) {
            const val = pendingValRef.current;
            pendingValRef.current = null;
            lastEmitAtRef.current = performance.now();
            lastEmittedValRef.current = val;
            onChangeRef.current(val);
          }
        }, 65);
      }
    }
  };

  const updateFromClientY = (clientY: number, forceEmit = false) => {
    const el = trackRef.current;
    if (!el || disabled) return;
    const rect = dragRectRef.current || el.getBoundingClientRect();
    const ratio = 1 - (clientY - rect.top) / Math.max(1, rect.height);
    const next = Math.max(0, Math.min(100, Math.round(ratio * 100)));
    if (next !== latestValRef.current) {
      latestValRef.current = next;
      paintDirectVisual(next);
      if (forceEmit) {
        setLocalVal(next);
      }
    } else if (forceEmit) {
      setLocalVal(next);
    }
    emitThrottled(next, forceEmit);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    const el = trackRef.current;
    const rect = el ? el.getBoundingClientRect() : null;
    dragRectRef.current = rect;
    draggingRef.current = true;
    setDragging(true);
    movedRef.current = false;
    startYRef.current = e.clientY;
    lastEmittedValRef.current = -1;
    const inIconZone = Boolean(onIconClick && rect && e.clientY >= rect.bottom - 44);
    iconTapCandidateRef.current = inIconZone;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
    // If tapping the bottom mute/icon zone, wait to see if user drags or completes a clean tap
    if (!inIconZone) {
      updateFromClientY(e.clientY, true);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current || disabled) return;
    if (Math.abs(e.clientY - startYRef.current) > 4) {
      movedRef.current = true;
      iconTapCandidateRef.current = false;
    }
    if (!iconTapCandidateRef.current) {
      updateFromClientY(e.clientY, false);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    const rect = dragRectRef.current || trackRef.current?.getBoundingClientRect() || null;
    const wasTap = !movedRef.current;
    const wasIconTap = iconTapCandidateRef.current;
    iconTapCandidateRef.current = false;

    if (wasTap && onIconClick && (wasIconTap || (rect && e.clientY >= rect.bottom - 44))) {
      draggingRef.current = false;
      dragRectRef.current = null;
      setDragging(false);
      onIconClick();
      return;
    }
    updateFromClientY(e.clientY, true);
    const committed = latestValRef.current;
    commitHoldValRef.current = committed;
    commitHoldUntilRef.current = Date.now() + 650;
    draggingRef.current = false;
    dragRectRef.current = null;
    setDragging(false);
    onCommitRef.current?.(committed);
  };

  const clamped = Math.max(0, Math.min(100, localVal));
  const displayLabel = formatValue ? formatValue(clamped) : `${clamped}%`;

  return (
    <div
      ref={trackRef}
      role="slider"
      data-snow-frost="pill"
      data-no-sheet-drag="true"
      data-no-pull="true"
      tabIndex={disabled ? -1 : 0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={clamped}
      onTouchStart={(e) => {
        if (!disabled) e.stopPropagation();
      }}
      onTouchMove={(e) => {
        if (!disabled && e.cancelable) e.preventDefault();
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onKeyDown={(e) => {
        if (disabled) return;
        if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
          e.preventDefault();
          const next = Math.min(100, latestValRef.current + 5);
          latestValRef.current = next;
          paintDirectVisual(next);
          setLocalVal(next);
          emitThrottled(next, true);
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
          e.preventDefault();
          const next = Math.max(0, latestValRef.current - 5);
          latestValRef.current = next;
          paintDirectVisual(next);
          setLocalVal(next);
          emitThrottled(next, true);
        }
      }}
      className={`relative w-[54px] ${heightClass} rounded-[12px] bg-[color-mix(in_srgb,var(--bg-canvas)_74%,var(--accent-core)_7%)] backdrop-blur-md border border-[var(--border-hairline)] overflow-hidden select-none touch-none cursor-pointer flex flex-col items-center justify-between py-2.5 transition-opacity ${
        disabled ? 'opacity-45 cursor-not-allowed' : ''
      } ${className}`}
    >
      {/* GPU-composited rising fill (direct DOM scaleY = zero reflow, zero stutter) */}
      <div
        ref={fillRef}
        aria-hidden="true"
        style={{
          transform: `scaleY(${(clamped / 100).toFixed(4)})`,
          transformOrigin: 'bottom',
          transition: dragging ? 'none' : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
          background:
            tone === 'neutral'
              ? undefined
              : 'linear-gradient(to top, var(--accent-btn-bottom), var(--accent-grad-from))',
        }}
        className={`pointer-events-none absolute inset-0 will-change-transform ${
          tone === 'neutral'
            ? 'bg-gradient-to-t from-zinc-200/85 via-zinc-100/80 to-white/75 dark:from-zinc-300/32 dark:via-zinc-200/26 dark:to-white/22'
            : ''
        }`}
      >
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-3 bg-gradient-to-b from-white/25 to-transparent"
        />
      </div>

      {/* Low-opacity numeric readout inside top (never blocks touch sliding) */}
      <span
        ref={valueTextRef}
        className={`relative z-10 text-[10.5px] font-semibold tabular-nums leading-none pointer-events-none select-none transition-colors ${
          tone === 'neutral'
            ? 'text-[var(--text-primary)] opacity-70'
            : clamped >= 86
              ? 'text-white/90'
              : 'text-[var(--text-primary)] opacity-55'
        }`}
      >
        {displayLabel}
      </span>

      {/* Visual icon seated cleanly inside bottom — switches to crisp light tone when filled */}
      <span
        aria-hidden="true"
        className={`relative z-10 w-8 h-8 rounded-lg flex items-center justify-center pointer-events-none select-none transition-colors ${
          tone === 'neutral'
            ? 'text-[var(--text-primary)] opacity-90'
            : clamped >= 22
              ? 'text-white'
              : 'text-[var(--text-primary)] opacity-80'
        }`}
      >
        {renderIcon ? renderIcon(tone !== 'neutral' && clamped >= 22) : icon}
      </span>
    </div>
  );
};
