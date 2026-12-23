import React, { useEffect, useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { useBackHandler } from '../hooks/useBackStack';
import { OrangeCheckCircle } from './CustomIcons';

interface ActionSheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  /** Keep bottom sheets clean & headerless by default (WhatsApp/native style). */
  showHeader?: boolean;
  children: React.ReactNode;
}

/**
 * Smooth WhatsApp-style animated bottom sheet:
 * - Zero scrollbar flicker or viewport width shrink during open/close/drag
 * - Headerless by default (clean top drag pill + direct spacious options)
 * - Registers on global hardware-Back LIFO stack so phone Back closes it first
 */
export const ActionSheet: React.FC<ActionSheetProps> = ({
  open,
  onClose,
  title,
  subtitle,
  showHeader = false,
  children,
}) => {
  const [rendered, setRendered] = useState(open);
  const [visible, setVisible] = useState(false);
  const [dragY, setDragY] = useState(0);
  const [dragging, setDragging] = useState(false);

  const startYRef = useRef<number>(0);
  const startTimeRef = useRef<number>(0);
  const pointerIdRef = useRef<number | null>(null);

  // Hardware/gesture Back button closes this sheet first
  useBackHandler(open, onClose);

  useEffect(() => {
    if (open) {
      setRendered(true);
      setDragY(0);
      const raf = window.requestAnimationFrame(() => {
        setVisible(true);
      });
      return () => window.cancelAnimationFrame(raf);
    } else if (rendered) {
      setVisible(false);
      const timer = window.setTimeout(() => {
        setRendered(false);
        setDragY(0);
      }, 240);
      return () => window.clearTimeout(timer);
    }
  }, [open, rendered]);

  // Lock background scroll cleanly without causing scrollbar gutter layout shift
  useEffect(() => {
    if (!rendered) return;
    const prevOverflow = document.body.style.overflow;
    const prevOverscroll = document.body.style.overscrollBehavior;
    document.body.style.overflow = 'hidden';
    document.body.style.overscrollBehavior = 'none';
    return () => {
      document.body.style.overflow = prevOverflow;
      document.body.style.overscrollBehavior = prevOverscroll;
    };
  }, [rendered]);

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
    if (delta < 0) {
      setDragY(Math.max(-14, delta * 0.16));
    } else {
      setDragY(delta);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || pointerIdRef.current !== e.pointerId) return;
    setDragging(false);
    pointerIdRef.current = null;
    const elapsed = Math.max(1, performance.now() - startTimeRef.current);
    const velocity = dragY / elapsed;
    if (dragY > 82 || velocity > 0.5) {
      setVisible(false);
      window.setTimeout(() => {
        onClose();
      }, 170);
    } else {
      setDragY(0);
    }
  };

  const backdropProgress = visible ? Math.max(0.08, 1 - Math.max(0, dragY) / 380) : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-hidden"
      style={{
        backgroundColor: `rgba(0, 0, 0, ${(0.58 * backdropProgress).toFixed(3)})`,
        backdropFilter: visible ? 'blur(5px)' : 'blur(0px)',
        transition: dragging
          ? 'none'
          : 'background-color 220ms cubic-bezier(0.22, 1, 0.36, 1), backdrop-filter 220ms ease',
      }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title || 'Options'}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          transform: visible ? `translate3d(0, ${dragY}px, 0)` : 'translate3d(0, 100%, 0)',
          opacity: visible ? 1 : 0.65,
          transition: dragging
            ? 'none'
            : 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1), opacity 210ms ease',
        }}
        className="w-full sm:max-w-[430px] rounded-t-[26px] sm:rounded-[22px] app-sheet overflow-hidden will-change-transform"
      >
        {/* Swipe-down Drag Pill Handle */}
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="touch-none select-none cursor-grab active:cursor-grabbing pt-3 pb-2 flex flex-col items-center"
        >
          <span className="w-10 h-1 rounded-full bg-zinc-500/35" />
          {showHeader && title && (
            <div className="w-full px-5 pt-3 pb-1 text-left">
              <h3 className="font-display text-[15px] font-semibold tracking-tight truncate">
                {title}
              </h3>
              {subtitle && (
                <p className="text-[11.5px] text-[var(--text-muted)] truncate mt-0.5">{subtitle}</p>
              )}
            </div>
          )}
        </div>

        <div className="px-4 pt-2 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5 max-h-[78dvh] overflow-y-auto overflow-x-hidden no-scrollbar">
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
  solidDanger?: boolean;
  active?: boolean;
  showChevron?: boolean;
  onClick?: () => void;
  href?: string;
  download?: string;
}

/**
 * Clean spacious 54px+ touch menu row:
 * - Selected state uses subtle luminance + compact orange checkmark badge (no orange box fills).
 * - Danger menu items use clean neutral row surface with subtle red icon & label (no harsh red rectangle).
 */
export const SheetOptionRow: React.FC<SheetOptionRowProps> = ({
  icon,
  label,
  description,
  trailing,
  danger = false,
  solidDanger = false,
  active = false,
  showChevron = false,
  onClick,
  href,
  download,
}) => {
  const baseClasses = `w-full min-h-[54px] px-3.5 py-2.5 rounded-[15px] flex items-center justify-between gap-3.5 text-left transition-all active:scale-[0.985] ${
    solidDanger
      ? 'bg-[#DC2626] hover:bg-[#EF4444] text-white'
      : active
        ? 'bg-white/[0.08] text-[var(--text-primary)] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
        : 'bg-[var(--bg-subtle)] hover:brightness-110 text-[var(--text-primary)]'
  }`;

  const content = (
    <>
      <div className="flex items-center gap-3.5 min-w-0 flex-1">
        {icon && (
          <span
            className={`w-9 h-9 rounded-[11px] flex items-center justify-center shrink-0 ${
              solidDanger
                ? 'bg-white/15 text-white'
                : danger
                  ? 'bg-white/[0.06] text-[#F87171]'
                  : 'bg-white/[0.06] text-[var(--text-primary)]'
            }`}
          >
            {icon}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p
            className={`text-[14px] font-medium leading-snug truncate ${
              danger && !solidDanger ? 'text-[#F87171]' : ''
            }`}
          >
            {label}
          </p>
          {description && (
            <p
              className={`text-[11.5px] leading-tight truncate mt-0.5 ${
                solidDanger ? 'text-white/80' : 'text-[var(--text-muted)]'
              }`}
            >
              {description}
            </p>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {trailing ?? (active && !danger && !solidDanger ? <OrangeCheckCircle checked size="sm" /> : null)}
        {showChevron && (
          <ChevronRight
            className={`w-4 h-4 ${solidDanger ? 'text-white/80' : 'text-[var(--text-muted)]'}`}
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
