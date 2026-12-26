import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight } from 'lucide-react';
import { useBackHandler } from '../hooks/useBackStack';
import { OrangeCheckCircle } from './CustomIcons';
import { acquireModalScrollLock } from './ViewportModal';

interface ActionSheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  /** Keep bottom sheets clean & headerless by default (WhatsApp/native style). */
  showHeader?: boolean;
  /** Optional tall 90dvh sheet layout for media/gallery pickers. */
  tall?: boolean;
  children: React.ReactNode;
}

/**
 * Ultra-fast, zero-lag GPU-composited bottom sheet:
 * - Zero backdrop-filter blur recomposition and zero React setState during swipe-down
 * - Drives sheet transform + backdrop opacity directly on DOM refs at 60/120fps
 * - Snappy 180ms native spring curve on open, release, and dismiss
 * - Registers on global hardware-Back LIFO stack so phone Back closes it first
 */
export const ActionSheet: React.FC<ActionSheetProps> = ({
  open,
  onClose,
  title,
  subtitle,
  showHeader = false,
  tall = false,
  children,
}) => {
  const [rendered, setRendered] = useState(open);
  const [visible, setVisible] = useState(false);

  const backdropRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const startXRef = useRef<number>(0);
  const startYRef = useRef<number>(0);
  const startTimeRef = useRef<number>(0);
  const trackingRef = useRef<boolean>(false);
  const engagedRef = useRef<boolean>(false);
  const didDragRef = useRef<boolean>(false);
  const dragYRef = useRef<number>(0);

  // Hardware/gesture Back button closes this sheet first
  useBackHandler(open, onClose);

  useEffect(() => {
    if (open) {
      setRendered(true);
      dragYRef.current = 0;
      let raf1 = 0;
      let raf2 = 0;
      raf1 = window.requestAnimationFrame(() => {
        const sheetEl = sheetRef.current;
        const backdropEl = backdropRef.current;
        if (sheetEl) {
          sheetEl.style.transition = 'none';
          sheetEl.style.transform = 'translate3d(0, 100%, 0)';
          void sheetEl.offsetHeight;
          sheetEl.style.transition = 'transform 245ms cubic-bezier(0.22, 1, 0.36, 1)';
        }
        if (backdropEl) {
          backdropEl.style.transition = 'none';
          backdropEl.style.opacity = '0';
          backdropEl.style.transition = 'opacity 220ms ease-out';
        }
        raf2 = window.requestAnimationFrame(() => {
          if (sheetRef.current) sheetRef.current.style.transform = '';
          if (backdropRef.current) backdropRef.current.style.opacity = '';
          setVisible(true);
        });
      });
      return () => {
        window.cancelAnimationFrame(raf1);
        window.cancelAnimationFrame(raf2);
      };
    } else if (rendered) {
      if (sheetRef.current) {
        sheetRef.current.style.transition = 'transform 205ms cubic-bezier(0.32, 0.72, 0, 1)';
        sheetRef.current.style.transform = '';
      }
      if (backdropRef.current) {
        backdropRef.current.style.transition = 'opacity 190ms ease-out';
        backdropRef.current.style.opacity = '';
      }
      setVisible(false);
      const timer = window.setTimeout(() => {
        setRendered(false);
        dragYRef.current = 0;
      }, 225);
      return () => window.clearTimeout(timer);
    }
  }, [open, rendered]);

  // Lock background scroll cleanly across body & inner scroll containers
  useEffect(() => {
    if (!rendered) return;
    return acquireModalScrollLock();
  }, [rendered]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  // Unified native non-passive touch + mouse full-surface swipe-down listener (100% DOM-driven, 0 re-renders)
  useEffect(() => {
    if (!rendered) return;
    const sheetEl = sheetRef.current;
    const backdropEl = backdropRef.current;
    if (!sheetEl) return;

    const shouldIgnoreTarget = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
      return Boolean(
        el &&
          el.closest(
            'input, textarea, select, canvas, [role="slider"], [data-no-sheet-drag="true"]'
          )
      );
    };

    const setDirectDragVisual = (y: number) => {
      sheetEl.style.transition = 'none';
      sheetEl.style.transform = `translate3d(0, ${y}px, 0)`;
      if (backdropEl) {
        const h = Math.max(220, sheetEl.offsetHeight || 320);
        const progress = Math.max(0.05, 1 - Math.max(0, y) / h);
        backdropEl.style.transition = 'none';
        backdropEl.style.opacity = progress.toFixed(3);
      }
    };

    const restoreTransitions = () => {
      sheetEl.style.transition = 'transform 185ms cubic-bezier(0.22, 1, 0.36, 1)';
      if (backdropEl) {
        backdropEl.style.transition = 'opacity 175ms ease-out';
      }
    };

    const startGesture = (clientX: number, clientY: number, target: EventTarget | null) => {
      if (shouldIgnoreTarget(target)) return;
      const onHandle = Boolean(
        handleRef.current && target instanceof Node && handleRef.current.contains(target)
      );
      startXRef.current = clientX;
      startYRef.current = clientY;
      startTimeRef.current = performance.now();
      trackingRef.current = true;
      didDragRef.current = false;
      engagedRef.current = onHandle;
      if (onHandle) {
        setDirectDragVisual(0);
      }
    };

    const moveGesture = (clientX: number, clientY: number, preventDefault?: () => void) => {
      if (!trackingRef.current) return;
      const dx = clientX - startXRef.current;
      const dy = clientY - startYRef.current;

      if (!engagedRef.current) {
        const contentEl = contentRef.current;
        if (contentEl) {
          const isScrollable = contentEl.scrollHeight > contentEl.clientHeight + 2;
          if (isScrollable || contentEl.scrollTop > 1) {
            trackingRef.current = false;
            return;
          }
        }
        if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) {
          trackingRef.current = false;
          return;
        }
        if (dy < -6) {
          trackingRef.current = false;
          return;
        }
        if (dy > 5 && dy >= Math.abs(dx) * 1.1) {
          engagedRef.current = true;
          didDragRef.current = true;
          startYRef.current = clientY;
          startTimeRef.current = performance.now();
          preventDefault?.();
        }
        return;
      }

      preventDefault?.();
      didDragRef.current = true;
      const nextY = dy < 0 ? Math.max(-14, dy * 0.12) : dy;
      dragYRef.current = nextY;
      setDirectDragVisual(nextY);
    };

    const endGesture = () => {
      if (!trackingRef.current) return;
      const wasEngaged = engagedRef.current;
      trackingRef.current = false;
      engagedRef.current = false;

      if (!wasEngaged) return;

      const currentY = dragYRef.current;
      const sheetHeight = sheetEl.offsetHeight || 320;
      const elapsed = Math.max(1, performance.now() - startTimeRef.current);
      const velocity = currentY / elapsed;

      restoreTransitions();

      if (currentY > Math.min(sheetHeight * 0.34, 130) || (velocity > 0.42 && currentY > 28)) {
        sheetEl.style.transform = 'translate3d(0, 100%, 0)';
        if (backdropEl) backdropEl.style.opacity = '0';
        window.setTimeout(() => {
          onCloseRef.current();
        }, 160);
      } else {
        dragYRef.current = 0;
        sheetEl.style.transform = 'translate3d(0, 0px, 0)';
        if (backdropEl) backdropEl.style.opacity = '1';
      }
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      startGesture(t.clientX, t.clientY, e.target);
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!trackingRef.current || e.touches.length !== 1) return;
      const t = e.touches[0];
      moveGesture(t.clientX, t.clientY, () => {
        if (e.cancelable) e.preventDefault();
      });
    };

    const onTouchEnd = () => endGesture();

    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0) return;
      startGesture(e.clientX, e.clientY, e.target);
    };
    const onMouseMove = (e: MouseEvent) => {
      if (!trackingRef.current) return;
      moveGesture(e.clientX, e.clientY, () => e.preventDefault());
    };
    const onMouseUp = () => endGesture();

    sheetEl.addEventListener('touchstart', onTouchStart, { passive: true });
    sheetEl.addEventListener('touchmove', onTouchMove, { passive: false });
    sheetEl.addEventListener('touchend', onTouchEnd, { passive: true });
    sheetEl.addEventListener('touchcancel', onTouchEnd, { passive: true });

    sheetEl.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);

    return () => {
      sheetEl.removeEventListener('touchstart', onTouchStart);
      sheetEl.removeEventListener('touchmove', onTouchMove);
      sheetEl.removeEventListener('touchend', onTouchEnd);
      sheetEl.removeEventListener('touchcancel', onTouchEnd);

      sheetEl.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [rendered]);

  if (!rendered || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[95] flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-hidden"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title || 'Options'}
    >
      {/* Pure GPU-composited dark scrim — zero backdrop-filter blur lag */}
      <div
        ref={backdropRef}
        aria-hidden="true"
        className="absolute inset-0 bg-black/58 will-change-[opacity]"
        style={{
          opacity: visible ? 1 : 0,
          transition: 'opacity 175ms ease-out',
        }}
      />

      <div
        ref={sheetRef}
        data-snow-modal="sheet"
        onClick={(e) => e.stopPropagation()}
        onClickCapture={(e) => {
          if (didDragRef.current) {
            e.preventDefault();
            e.stopPropagation();
            didDragRef.current = false;
          }
        }}
        style={{
          transform: visible ? 'translate3d(0, 0px, 0)' : 'translate3d(0, 100%, 0)',
          transition: 'transform 185ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
        className="relative z-10 w-full sm:max-w-[430px] rounded-t-[26px] sm:rounded-[22px] app-sheet overflow-hidden will-change-transform select-none"
      >
        {/* Swipe-down Drag Pill Handle */}
        <div
          ref={handleRef}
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
          className={`px-4 pt-2 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5 ${
            tall ? 'h-[82dvh]' : 'max-h-[78dvh]'
          } overflow-y-auto overflow-x-hidden no-scrollbar`}
        >
          {children}
        </div>
      </div>
    </div>,
    document.body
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
 * - Selected state uses subtle theme-adaptive luminance + glow-free orange checkmark badge.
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
  const baseClasses = `relative overflow-hidden w-full min-h-[54px] px-3.5 py-2.5 rounded-[15px] flex items-center justify-between gap-3.5 text-left transition-transform duration-100 active:scale-[0.985] ${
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
                  ? 'bg-red-500/14 text-red-300'
                  : 'bg-[var(--bg-icon-well)] text-[var(--text-primary)]'
            }`}
          >
            {icon}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p
            className="text-[14px] font-medium leading-snug truncate"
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
      <a href={href} download={download} onClick={onClick} data-snow-frost="row" className={baseClasses}>
        {content}
      </a>
    );
  }

  return (
    <button type="button" onClick={onClick} data-snow-frost="row" className={baseClasses}>
      {content}
    </button>
  );
};
