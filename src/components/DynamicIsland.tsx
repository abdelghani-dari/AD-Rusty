import React, { useEffect, useRef, useState } from 'react';
import { FluentIcon, type FluentIconId } from './FluentIllustrations';

export interface DynamicIslandEvent {
  id: string;
  title: string;
  detail?: string;
  tone?: 'neutral' | 'accent' | 'warning';
  kind?: 'app' | 'phone' | 'message' | 'files' | 'mirror' | 'otp' | 'pip';
}

interface DynamicIslandProps {
  enabled: boolean;
  latestEvent: DynamicIslandEvent | null;
  connectedPeerName?: string;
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
 * - Never interrupts while actively focused inside the app window (only appears for real incoming alerts when unfocused)
 * - Smooth width grow/shrink transitions, glass theme tint, page illustration icon, and swipe up/left/right to dismiss
 */
export const DynamicIsland: React.FC<DynamicIslandProps> = ({
  enabled,
  latestEvent,
  connectedPeerName,
  onAction,
}) => {
  const [visibleEvent, setVisibleEvent] = useState<DynamicIslandEvent | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [opening, setOpening] = useState(false);
  const [drag, setDrag] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const startRef = useRef<{ x: number; y: number; moved: boolean } | null>(null);

  useEffect(() => {
    if (!enabled || !latestEvent) return;
    // Never show inside the active focused app window
    if (typeof document !== 'undefined' && !document.hidden && document.hasFocus()) {
      return;
    }
    setVisibleEvent(latestEvent);
    setDrag({ x: 0, y: 0 });
    setOpening(false);
    const openRaf = window.requestAnimationFrame(() => setExpanded(true));
    const hideTimer = window.setTimeout(() => setExpanded(false), 5200);
    const clearTimer = window.setTimeout(() => {
      setVisibleEvent((prev) => (prev?.id === latestEvent.id ? null : prev));
    }, 5600);
    return () => {
      window.cancelAnimationFrame(openRaf);
      window.clearTimeout(hideTimer);
      window.clearTimeout(clearTimer);
    };
  }, [enabled, latestEvent]);

  if (!enabled || !visibleEvent) return null;

  const iconId = mapEventIcon(visibleEvent.kind);

  return (
    <div
      aria-live="polite"
      className="fixed top-3 left-1/2 -translate-x-1/2 z-[90] pointer-events-none"
    >
      <div
        role="status"
        onPointerDown={(e) => {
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
            setExpanded(false);
            window.setTimeout(() => setVisibleEvent(null), 260);
          } else {
            setDrag({ x: 0, y: 0 });
            if (!st.moved) {
              setOpening(true);
              window.setTimeout(() => {
                onAction?.(visibleEvent);
                setExpanded(false);
                setVisibleEvent(null);
              }, 170);
            }
          }
        }}
        style={{
          width: expanded ? (opening ? 388 : 356) : 124,
          transform: `translate3d(${drag.x}px, ${expanded ? drag.y : -12}px, 0) scale(${
            expanded ? (opening ? 1.04 : 1) : 0.85
          })`,
          opacity: expanded ? 1 : 0,
          transition: dragging
            ? 'none'
            : 'width 360ms cubic-bezier(0.22,1,0.36,1), transform 320ms cubic-bezier(0.22,1,0.36,1), opacity 240ms ease',
        }}
        className="pointer-events-auto dynamic-island-pill flex items-center gap-3 rounded-full px-3.5 py-2 cursor-pointer overflow-hidden touch-none select-none"
      >
        <span className="w-8 h-8 rounded-full bg-white/[0.08] flex items-center justify-center shrink-0">
          <FluentIcon id={iconId} size={20} />
        </span>

        <div className="min-w-0 flex-1">
          <p className="text-[12.5px] font-semibold text-[var(--text-primary)] truncate leading-tight">
            {visibleEvent.title}
          </p>
          {(visibleEvent.detail || connectedPeerName) && (
            <p className="text-[11px] text-[var(--text-muted)] truncate leading-tight mt-0.5">
              {visibleEvent.detail || connectedPeerName}
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
