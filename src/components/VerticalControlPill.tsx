import React, { useEffect, useRef, useState } from 'react';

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
 * Lag-free 60/120fps vertical OS slider control:
 * - Translucent warm orange fill rendered purely via GPU transform: scaleY() (zero layout reflow)
 * - Immediate local visual feedback during drag with throttled outbound host sync + final flush
 * - Crisp semi-rounded corners (12px) and clean percentage + icon overlay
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
  const lastEmitAtRef = useRef(0);
  const lastEmittedValRef = useRef<number>(-1);
  const pendingValRef = useRef<number | null>(null);
  const trailingTimerRef = useRef<number | null>(null);

  const [dragging, setDragging] = useState(false);
  const [localVal, setLocalVal] = useState(() =>
    Math.max(0, Math.min(100, Math.round(muted ? 0 : value)))
  );

  // Sync from remote host only when the user is not actively sliding
  useEffect(() => {
    if (!draggingRef.current) {
      setLocalVal(Math.max(0, Math.min(100, Math.round(muted ? 0 : value))));
    }
  }, [value, muted]);

  useEffect(() => {
    return () => {
      if (trailingTimerRef.current) window.clearTimeout(trailingTimerRef.current);
    };
  }, []);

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
        onChange(next);
      }
      return;
    }

    const now = performance.now();
    if (now - lastEmitAtRef.current >= 42) {
      lastEmitAtRef.current = now;
      lastEmittedValRef.current = next;
      pendingValRef.current = null;
      onChange(next);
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
            onChange(val);
          }
        }, 42);
      }
    }
  };

  const updateFromClientY = (clientY: number, forceEmit = false) => {
    const el = trackRef.current;
    if (!el || disabled) return;
    const rect = el.getBoundingClientRect();
    const ratio = 1 - (clientY - rect.top) / Math.max(1, rect.height);
    const next = Math.max(0, Math.min(100, Math.round(ratio * 100)));
    setLocalVal(next);
    emitThrottled(next, forceEmit);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    draggingRef.current = true;
    setDragging(true);
    movedRef.current = false;
    startYRef.current = e.clientY;
    lastEmittedValRef.current = -1;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
    updateFromClientY(e.clientY, true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current || disabled) return;
    if (Math.abs(e.clientY - startYRef.current) > 4) {
      movedRef.current = true;
    }
    updateFromClientY(e.clientY, false);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    const el = trackRef.current;
    const wasTap = !movedRef.current;
    draggingRef.current = false;
    setDragging(false);

    if (wasTap && onIconClick && el) {
      const rect = el.getBoundingClientRect();
      // Quick stationary tap on the bottom icon area toggles mute without interfering with sliding
      if (e.clientY >= rect.bottom - 44) {
        onIconClick();
        return;
      }
    }
    updateFromClientY(e.clientY, true);
  };

  const clamped = Math.max(0, Math.min(100, localVal));

  return (
    <div
      ref={trackRef}
      role="slider"
      data-snow-frost="pill"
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
          const next = Math.min(100, clamped + 5);
          setLocalVal(next);
          emitThrottled(next, true);
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
          e.preventDefault();
          const next = Math.max(0, clamped - 5);
          setLocalVal(next);
          emitThrottled(next, true);
        }
      }}
      className={`relative w-[54px] ${heightClass} rounded-[12px] bg-[var(--bg-subtle)] border border-[var(--border-hairline)] overflow-hidden select-none touch-none cursor-ns-resize flex flex-col items-center justify-between py-2.5 transition-opacity ${
        disabled ? 'opacity-45 cursor-not-allowed' : ''
      } ${className}`}
    >
      {/* GPU-composited rising translucent orange fill (scaleY = zero reflow, 120fps smooth) */}
      <div
        aria-hidden="true"
        style={{
          transform: `scaleY(${(clamped / 100).toFixed(4)})`,
          transformOrigin: 'bottom',
          transition: dragging ? 'none' : 'transform 120ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
        className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#C2410C]/80 via-[#EA580C]/72 to-[#FB923C]/65 will-change-transform"
      >
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-3 bg-gradient-to-b from-white/30 to-transparent"
        />
      </div>

      {/* Low-opacity numeric percentage inside top (never blocks touch sliding) */}
      <span
        className={`relative z-10 text-[10px] font-mono font-semibold tabular-nums leading-none pointer-events-none select-none transition-colors ${
          clamped >= 86
            ? 'text-white/90'
            : 'text-[var(--text-primary)] opacity-55'
        }`}
      >
        {clamped}%
      </span>

      {/* Visual icon seated cleanly inside bottom (pointer-events-none so dragging over icon always slides smoothly) */}
      <span
        aria-hidden="true"
        className={`relative z-10 w-8 h-8 rounded-lg flex items-center justify-center pointer-events-none select-none transition-colors ${
          clamped >= 22
            ? 'text-white'
            : 'text-[var(--text-primary)] opacity-80'
        }`}
      >
        {icon}
      </span>
    </div>
  );
};
