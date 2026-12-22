import React, { useEffect, useRef, useState } from 'react';
import { ChevronRight, X } from 'lucide-react';

interface ActionSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}

/**
 * Native-grade animated bottom sheet with touch/pointer swipe-down dismissal.
 * On mobile, closes via swipe-down or backdrop tap (zero cramped 'X' close button).
 */
export const ActionSheet: React.FC<ActionSheetProps> = ({
  open,
  onClose,
  title,
  subtitle,
  children,
}) => {
  const [rendered, setRendered] = useState(open);
  const [closing, setClosing] = useState(false);
  const [dragY, setDragY] = useState(0);
  const [dragging, setDragging] = useState(false);

  const startYRef = useRef<number>(0);
  const startTimeRef = useRef<number>(0);
  const pointerIdRef = useRef<number | null>(null);

  useEffect(() => {
    if (open) {
      setRendered(true);
      setClosing(false);
      setDragY(0);
    } else if (rendered) {
      setClosing(true);
      const timer = window.setTimeout(() => {
        setRendered(false);
        setClosing(false);
        setDragY(0);
      }, 210);
      return () => window.clearTimeout(timer);
    }
  }, [open, rendered]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!rendered) return null;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    pointerIdRef.current = e.pointerId;
    startYRef.current = e.clientY;
    startTimeRef.current = performance.now();
    setDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || pointerIdRef.current !== e.pointerId) return;
    const delta = e.clientY - startYRef.current;
    // Slight rubber-band upward resistance, 1:1 follow downward
    if (delta < 0) {
      setDragY(Math.max(-18, delta * 0.2));
    } else {
      setDragY(delta);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || pointerIdRef.current !== e.pointerId) return;
    setDragging(false);
    pointerIdRef.current = null;
    const elapsed = Math.max(1, performance.now() - startTimeRef.current);
    const velocity = dragY / elapsed; // px per ms
    if (dragY > 88 || velocity > 0.55) {
      setClosing(true);
      setDragY(340);
      window.setTimeout(() => {
        onClose();
      }, 150);
    } else {
      setDragY(0);
    }
  };

  const backdropOpacity = closing
    ? 0
    : Math.max(0.15, 1 - Math.max(0, dragY) / 360);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
      style={{
        backgroundColor: `rgba(0, 0, 0, ${(0.64 * backdropOpacity).toFixed(3)})`,
        backdropFilter: closing ? 'blur(0px)' : 'blur(6px)',
        transition: dragging ? 'none' : 'background-color 210ms ease, backdrop-filter 210ms ease',
      }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          transform: closing
            ? 'translateY(100%)'
            : `translateY(${dragY}px)`,
          transition: dragging
            ? 'none'
            : 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease',
        }}
        className={`w-full sm:max-w-[440px] rounded-t-[26px] sm:rounded-[22px] app-sheet overflow-hidden ${
          !dragging && !closing ? 'animate-sheet-up' : ''
        }`}
      >
        {/* Interactive Swipe-to-Dismiss Handle + Header */}
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="touch-none select-none cursor-grab active:cursor-grabbing"
        >
          <div className="pt-3 pb-1.5 flex justify-center sm:hidden">
            <span className="w-10 h-1 rounded-full bg-zinc-500/35" />
          </div>

          <div className="px-5 pt-2.5 sm:pt-4 pb-3.5 flex items-center justify-between gap-3 border-b border-[var(--border-hairline)]">
            <div className="min-w-0">
              <h3 className="font-display text-[15px] font-semibold tracking-tight truncate">
                {title}
              </h3>
              {subtitle && (
                <p className="text-[11.5px] text-[var(--text-muted)] truncate mt-0.5">{subtitle}</p>
              )}
            </div>

            {/* Close button shown ONLY on desktop modal; mobile relies on swipe-down & backdrop tap */}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="hidden sm:flex w-8 h-8 rounded-xl hover:bg-white/[0.08] items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="px-5 pt-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5 max-h-[76vh] overflow-y-auto no-scrollbar">
          {children}
        </div>
      </div>
    </div>
  );
};

interface SheetOptionRowProps {
  icon?: React.ReactNode;
  label: string;
  description?: string;
  trailing?: React.ReactNode;
  danger?: boolean;
  active?: boolean;
  showChevron?: boolean;
  onClick?: () => void;
  href?: string;
  download?: string;
}

/**
 * Flagship spacious 54px+ touch menu row for bottom sheets.
 */
export const SheetOptionRow: React.FC<SheetOptionRowProps> = ({
  icon,
  label,
  description,
  trailing,
  danger = false,
  active = false,
  showChevron = false,
  onClick,
  href,
  download,
}) => {
  const baseClasses = `w-full min-h-[54px] px-3.5 py-2.5 rounded-[14px] flex items-center justify-between gap-3.5 text-left transition-all active:scale-[0.985] ${
    danger
      ? 'bg-[#DC2626] hover:bg-[#EF4444] text-white'
      : active
        ? 'bg-[#EA580C] text-white'
        : 'bg-[var(--bg-subtle)] hover:brightness-110 text-[var(--text-primary)]'
  }`;

  const content = (
    <>
      <div className="flex items-center gap-3.5 min-w-0 flex-1">
        {icon && (
          <span
            className={`w-9 h-9 rounded-[11px] flex items-center justify-center shrink-0 ${
              danger || active
                ? 'bg-white/15 text-white'
                : 'bg-white/[0.07] text-[var(--text-primary)]'
            }`}
          >
            {icon}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="text-[13.5px] font-semibold leading-snug truncate">{label}</p>
          {description && (
            <p
              className={`text-[11.5px] leading-tight truncate mt-0.5 ${
                danger || active ? 'text-white/80' : 'text-[var(--text-muted)]'
              }`}
            >
              {description}
            </p>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {trailing}
        {showChevron && (
          <ChevronRight
            className={`w-4 h-4 ${danger || active ? 'text-white/80' : 'text-[var(--text-muted)]'}`}
          />
        )}
      </div>
    </>
  );

  if (href) {
    return (
      <a href={href} download={download} onClick={onClick} className={baseClasses}>
        {content}
      </a>
    );
  }

  return (
    <button type="button" onClick={onClick} className={baseClasses}>
      {content}
    </button>
  );
};
