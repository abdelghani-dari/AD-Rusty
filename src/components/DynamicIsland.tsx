import React, { useEffect, useState } from 'react';
import { Bell, MessageSquare, MonitorSmartphone, X } from 'lucide-react';

export interface DynamicIslandEvent {
  id: string;
  title: string;
  detail?: string;
  tone?: 'neutral' | 'accent' | 'warning';
  kind?: 'app' | 'phone' | 'message';
}

interface DynamicIslandProps {
  enabled: boolean;
  latestEvent: DynamicIslandEvent | null;
  connectedPeerName?: string;
  onAction?: () => void;
}

/**
 * Minimalist Apple-style glass Dynamic Island pill pinned at desktop top-center.
 * Expands smoothly when an app or incoming phone notification arrives, then settles back quietly.
 */
export const DynamicIsland: React.FC<DynamicIslandProps> = ({
  enabled,
  latestEvent,
  connectedPeerName,
  onAction,
}) => {
  const [visibleEvent, setVisibleEvent] = useState<DynamicIslandEvent | null>(null);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (!enabled || !latestEvent) return;
    setVisibleEvent(latestEvent);
    setExpanded(true);
    const hideTimer = window.setTimeout(() => {
      setExpanded(false);
    }, 4200);
    const clearTimer = window.setTimeout(() => {
      setVisibleEvent((prev) => (prev?.id === latestEvent.id ? null : prev));
    }, 4700);
    return () => {
      window.clearTimeout(hideTimer);
      window.clearTimeout(clearTimer);
    };
  }, [enabled, latestEvent]);

  if (!enabled || !visibleEvent) return null;

  const Icon =
    visibleEvent.kind === 'message'
      ? MessageSquare
      : visibleEvent.kind === 'phone'
        ? MonitorSmartphone
        : Bell;

  const iconColor =
    visibleEvent.tone === 'warning'
      ? 'text-red-400'
      : visibleEvent.tone === 'accent'
        ? 'text-[var(--accent-core)]'
        : 'text-[var(--text-secondary)]';

  return (
    <div
      aria-live="polite"
      className="hidden md:flex fixed top-3 left-1/2 -translate-x-1/2 z-[60] pointer-events-none"
    >
      <div
        role="status"
        onClick={() => {
          if (onAction) onAction();
          setExpanded(false);
          setVisibleEvent(null);
        }}
        className={`pointer-events-auto dynamic-island-pill flex items-center gap-2.5 rounded-full cursor-pointer transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          expanded
            ? 'px-3.5 py-2 min-w-[230px] max-w-[380px] opacity-100 scale-100'
            : 'px-3 py-1.5 min-w-[110px] max-w-[180px] opacity-0 scale-90 -translate-y-2'
        }`}
      >
        <span className={`shrink-0 flex items-center justify-center ${iconColor}`}>
          <Icon className="w-4 h-4" strokeWidth={2} />
        </span>

        <div className="min-w-0 flex-1">
          <p className="text-[12px] font-medium text-[var(--text-primary)] truncate leading-tight">
            {visibleEvent.title}
          </p>
          {(visibleEvent.detail || connectedPeerName) && (
            <p className="text-[10.5px] text-[var(--text-muted)] truncate leading-tight mt-0.5">
              {visibleEvent.detail || connectedPeerName}
            </p>
          )}
        </div>

        <button
          type="button"
          aria-label="Dismiss notification"
          onClick={(e) => {
            e.stopPropagation();
            setExpanded(false);
            setVisibleEvent(null);
          }}
          className="w-5 h-5 rounded-full hover:bg-white/[0.1] text-[var(--text-muted)] hover:text-[var(--text-primary)] flex items-center justify-center shrink-0 transition-colors"
        >
          <X className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
};
