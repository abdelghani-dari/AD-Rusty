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
 * Smooth native-style animated bottom sheet:
 * - Full-surface smart drag-down from anywhere on the sheet (when inner scrollTop <= 0)
 * - Clean >12px downward deadzone so normal card/option clicks work cleanly and never misfire
 * - Zero scrollbar flicker or viewport width shrink during open/close/drag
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

  const sheetRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const startXRef = useRef<number>(0);
  const startYRef = useRef<number>(0);
  const startTimeRef = useRef<number>(0);
  const pointerIdRef = useRef<number | null>(null);
  const trackingRef = useRef<boolean>(false);
  const isHandleDragRef = useRef<boolean>(false);
  const didDragRef = useRef<boolean>(false);
  const dragYRef = useRef<number>(0);

  // Hardware/gesture Back button closes this sheet first
  useBackHandler(open, onClose);

  useEffect(() => {
    if (open) {
      setRendered(true);
      setDragY(0);
      dragYRef.current = 0;
      const raf = window.requestAnimationFrame(() => {
        setVisible(true);
      });
      return () => window.cancelAnimationFrame(raf);
    } else if (rendered) {
      setVisible(false);
      const timer = window.setTimeout(() => {
        setRendered(false);
        setDragY(0);
        dragYRef.current = 0;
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

  const beginTrack = (e: React.PointerEvent<HTMLDivElement>, fromHandle: boolean) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    // Never hijack range sliders, text inputs, or horizontal swipe-to-delete rows inside sheets
    if (target && target.closest('input, textarea, select, [data-no-sheet-drag="true"]')) return;

    pointerIdRef.current = e.pointerId;
    startXRef.current = e.clientX;
    startYRef.current = e.clientY;
    startTimeRef.current = performance.now();
    trackingRef.current = true;
    isHandleDragRef.current = fromHandle;
    didDragRef.current = false;

    if (fromHandle) {
      setDragging(true);
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    }
  };

  const handleSheetPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!trackingRef.current || pointerIdRef.current !== e.pointerId) return;
    const dx = e.clientX - startXRef.current;
    const dy = e.clientY - startYRef.current;

    if (!dragging) {
      // Only engage full-surface drag when inner content is at top and gesture is clearly downward
      const scrollTop = contentRef.current?.scrollTop ?? 0;
      if (scrollTop > 2) {
        trackingRef.current = false;
        return;
      }
      if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy)) {
        trackingRef.current = false;
        return;
      }
      if (dy > 8 && dy > Math.abs(dx) * 1.25) {
        didDragRef.current = true;
        setDragging(true);
        startYRef.current = e.clientY;
        startTimeRef.current = performance.now();
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Ignore
        }
      }
      return;
    }

    didDragRef.current = true;
    const nextY = dy < 0 ? Math.max(-16, dy * 0.14) : dy;
    dragYRef.current = nextY;
    setDragY(nextY);
  };

  const finishTrack = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!trackingRef.current || pointerIdRef.current !== e.pointerId) return;
    const wasDragging = dragging;
    trackingRef.current = false;
    pointerIdRef.current = null;
    isHandleDragRef.current = false;

    if (!wasDragging) return;
    setDragging(false);

    const currentY = dragYRef.current;
    const sheetHeight = sheetRef.current?.offsetHeight || 320;
    const elapsed = Math.max(1, performance.now() - startTimeRef.current);
    const velocity = currentY / elapsed; // px per ms

    // Close ONLY if dragged past half the sheet's height OR crisp fast downward flick; else spring bounce back open
    if (currentY > sheetHeight * 0.5 || (velocity > 0.68 && currentY > 44)) {
      setVisible(false);
      window.setTimeout(() => {
        onClose();
      }, 190);
    } else {
      dragYRef.current = 0;
      setDragY(0);
    }
  };

  const backdropProgress = visible
    ? Math.max(0.06, 1 - Math.max(0, dragY) / Math.max(240, sheetRef.current?.offsetHeight || 360))
    : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-hidden"
      style={{
        backgroundColor: `rgba(0, 0, 0, ${(0.56 * backdropProgress).toFixed(3)})`,
        backdropFilter: visible ? 'blur(5px)' : 'blur(0px)',
        transition: dragging
          ? 'none'
          : 'background-color 240ms cubic-bezier(0.22, 1, 0.36, 1), backdrop-filter 220ms ease',
      }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title || 'Options'}
    >
      <div
        ref={sheetRef}
        onClick={(e) => e.stopPropagation()}
        onClickCapture={(e) => {
          if (didDragRef.current) {
            e.preventDefault();
            e.stopPropagation();
            didDragRef.current = false;
          }
        }}
        onPointerDown={(e) => beginTrack(e, false)}
        onPointerMove={handleSheetPointerMove}
        onPointerUp={finishTrack}
        onPointerCancel={finishTrack}
        style={{
          transform: visible ? `translate3d(0, ${dragY}px, 0)` : 'translate3d(0, 100%, 0)',
          opacity: visible ? 1 : 0.72,
          transition: dragging
            ? 'none'
            : 'transform 310ms cubic-bezier(0.18, 0.96, 0.28, 1.03), opacity 210ms ease',
        }}
        className="w-full sm:max-w-[430px] rounded-t-[26px] sm:rounded-[22px] app-sheet overflow-hidden will-change-transform select-none"
      >
        {/* Swipe-down Drag Pill Handle */}
        <div
          onPointerDown={(e) => {
            e.stopPropagation();
            beginTrack(e, true);
          }}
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

        <div
          ref={contentRef}
          className="px-4 pt-2 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5 max-h-[78dvh] overflow-y-auto overflow-x-hidden no-scrollbar"
        >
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
 * - Selected state uses subtle theme-adaptive luminance + compact orange checkmark badge.
 * - Danger menu items use clean neutral row surface with subtle red icon & label.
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
        ? 'bg-[var(--bg-active-row)] text-[var(--text-primary)] ring-1 ring-[var(--border-hairline)]'
        : 'bg-[var(--bg-subtle)] hover:bg-[var(--bg-active-row)] text-[var(--text-primary)]'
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
                  ? 'bg-[var(--bg-icon-well)] text-[#EF4444]'
                  : 'bg-[var(--bg-icon-well)] text-[var(--text-primary)]'
            }`}
          >
            {icon}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p
            className={`text-[14px] font-medium leading-snug truncate ${
              danger && !solidDanger ? 'text-[#EF4444]' : ''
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
