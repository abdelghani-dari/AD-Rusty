import React, { useEffect, useRef, useState } from 'react';
import { Check, X } from 'lucide-react';
import { FluentIcon, type FluentIconId } from './FluentIllustrations';

export interface DynamicIslandEvent {
  id: string;
  title: string;
  detail?: string;
  tone?: 'neutral' | 'accent' | 'warning';
  kind?: 'app' | 'phone' | 'message' | 'files' | 'mirror' | 'otp' | 'pip' | 'window';
  primaryLabel?: string;
  onPrimary?: () => void;
  onDismiss?: () => void;
  sticky?: boolean;
}

interface DynamicIslandProps {
  enabled: boolean;
  latestEvent: DynamicIslandEvent | null;
  connectedPeerName?: string;
  allowWhenFocused?: boolean;
  onAction?: (event: DynamicIslandEvent) => void;
}

function mapEventIcon(kind?: DynamicIslandEvent['kind']): FluentIconId {
  switch (kind) {
    case 'message':
      return 'drop';
    case 'files':
      return 'gallery';
    case 'mirror':
    case 'phone':
    case 'window':
      return 'mirror';
    case 'otp':
      return 'otp';
    case 'pip':
      return 'pip';
    default:
      return 'home';
  }
}

/**
 * Apple / Honor-style glass Dynamic Island pill:
 * - Compact top-center inside the open app when `allowWhenFocused` is enabled
 * - Smooth width grow/shrink transitions, glass theme tint, action buttons, and swipe up/left/right to dismiss
 */
export const DynamicIsland: React.FC<DynamicIslandProps> = ({
  enabled,
  latestEvent,
  connectedPeerName,
  allowWhenFocused = false,
  onAction,
}) => {
  const [visibleEvent, setVisibleEvent] = useState<DynamicIslandEvent | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [opening, setOpening] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [drag, setDrag] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const startRef = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const clearTimerRef = useRef<number | null>(null);

  const clearTimers = () => {
    if (hideTimerRef.current) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    if (clearTimerRef.current) {
      window.clearTimeout(clearTimerRef.current);
      clearTimerRef.current = null;
    }
  };

  useEffect(() => {
    if (!enabled) {
      clearTimers();
      setExpanded(false);
      setVisibleEvent(null);
      return;
    }
    if (!latestEvent) {
      clearTimers();
      setExpanded(false);
      clearTimerRef.current = window.setTimeout(() => {
        setVisibleEvent(null);
      }, 300);
      return;
    }
    if (
      !allowWhenFocused &&
      typeof document !== 'undefined' &&
      !document.hidden &&
      document.hasFocus()
    ) {
      return;
    }

    clearTimers();
    setVisibleEvent(latestEvent);
    setDrag({ x: 0, y: 0 });
    setOpening(false);
    const openRaf = window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => setExpanded(true));
    });

    if (!latestEvent.sticky && !hovered) {
      hideTimerRef.current = window.setTimeout(() => setExpanded(false), 5200);
      clearTimerRef.current = window.setTimeout(() => {
        setVisibleEvent((prev) => (prev?.id === latestEvent.id ? null : prev));
      }, 5600);
    }

    return () => {
      window.cancelAnimationFrame(openRaf);
      clearTimers();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, allowWhenFocused, latestEvent?.id]);

  useEffect(() => {
    if (!visibleEvent || visibleEvent.sticky) return;
    if (hovered) {
      clearTimers();
    } else if (expanded) {
      clearTimers();
      hideTimerRef.current = window.setTimeout(() => setExpanded(false), 3800);
      clearTimerRef.current = window.setTimeout(() => {
        setVisibleEvent((prev) => (prev?.id === visibleEvent.id ? null : prev));
      }, 4200);
    }
  }, [hovered, expanded, visibleEvent]);

  if (!enabled || !visibleEvent) return null;

  const iconId = mapEventIcon(visibleEvent.kind);
  const hasActions = Boolean(visibleEvent.onPrimary);
  const targetWidth = expanded
    ? hasActions
      ? opening
        ? 444
        : 422
      : opening
        ? 380
        : 350
    : 122;

  const dismissNow = (callCallback = true) => {
    clearTimers();
    setExpanded(false);
    window.setTimeout(() => {
      setVisibleEvent(null);
      if (callCallback) visibleEvent.onDismiss?.();
    }, 240);
  };

  return (
    <div
      aria-live="polite"
      className="fixed top-2.5 left-1/2 -translate-x-1/2 z-[90] pointer-events-none"
    >
      <div
        role="status"
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest('button')) return;
          startRef.current = { x: e.clientX, y: e.clientY, moved: false };
          setDragging(true);
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // Ignore
          }
        }}
        onPointerMove={(e) => {
          const st = startRef.current;
          if (!st) return;
          const dx = e.clientX - st.x;
          const dy = e.clientY - st.y;
          if (Math.hypot(dx, dy) > 6) st.moved = true;
          setDrag({ x: dx, y: dy < 0 ? dy : dy * 0.2 });
        }}
        onPointerUp={(e) => {
          const st = startRef.current;
          startRef.current = null;
          setDragging(false);
          if (!st) return;
          const dx = e.clientX - st.x;
          const dy = e.clientY - st.y;
          if (Math.abs(dx) > 64 || dy < -28) {
            dismissNow(true);
          } else {
            setDrag({ x: 0, y: 0 });
            if (!st.moved && !hasActions) {
              setOpening(true);
              window.setTimeout(() => {
                onAction?.(visibleEvent);
                dismissNow(false);
              }, 160);
            }
          }
        }}
        style={{
          width: `min(${targetWidth}px, 94vw)`,
          transform: `translate3d(${drag.x}px, ${expanded ? drag.y : -10}px, 0) scale(${
            expanded ? (opening ? 1.03 : 1) : 0.86
          })`,
          opacity: expanded ? 1 : 0,
          transition: dragging
            ? 'none'
            : 'width 360ms cubic-bezier(0.22,1,0.36,1), transform 320ms cubic-bezier(0.22,1,0.36,1), opacity 240ms ease',
        }}
        className={`pointer-events-auto dynamic-island-pill flex items-center gap-2.5 ${
          hasActions ? 'rounded-[22px] px-3 py-2' : 'rounded-full px-3 py-1.5 cursor-pointer'
        } overflow-hidden touch-none select-none shadow-2xl`}
      >
        <span className="w-8 h-8 rounded-full bg-white/[0.08] flex items-center justify-center shrink-0">
          <FluentIcon id={iconId} size={19} />
        </span>

        <div className="min-w-0 flex-1">
          <p className="text-[12px] font-semibold text-[var(--text-primary)] truncate leading-tight">
            {visibleEvent.title}
          </p>
          {(visibleEvent.detail || connectedPeerName) && (
            <p className="text-[10.5px] text-[var(--text-muted)] truncate leading-tight mt-0.5">
              {visibleEvent.detail || connectedPeerName}
            </p>
          )}
        </div>

        {hasActions ? (
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              aria-label="Decline"
              onClick={(e) => {
                e.stopPropagation();
                dismissNow(true);
              }}
              className="w-7 h-7 rounded-full bg-white/[0.1] hover:bg-red-500/25 text-[var(--text-secondary)] hover:text-red-300 flex items-center justify-center transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                visibleEvent.onPrimary?.();
                dismissNow(false);
              }}
              className="h-7 px-2.5 rounded-full btn-primary-rust text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <Check className="w-3 h-3" strokeWidth={2.5} />
              <span>{visibleEvent.primaryLabel || 'Accept'}</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            aria-label="Dismiss"
            onClick={(e) => {
              e.stopPropagation();
              dismissNow(true);
            }}
            className="w-6 h-6 rounded-full hover:bg-white/[0.12] text-[var(--text-muted)] hover:text-[var(--text-primary)] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-3 h-3" />
          </button>
        )}
      </div>
    </div>
  );
};
