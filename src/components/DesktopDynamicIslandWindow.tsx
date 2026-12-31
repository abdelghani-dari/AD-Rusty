import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, Check, MessageSquare, MonitorSmartphone, PictureInPicture2, FolderOpen, X } from 'lucide-react';
import { BrandLogo } from './BrandLogo';

interface IslandPayload {
  id: string;
  kind: 'message' | 'mirror' | 'mirror-request' | 'pip' | 'files' | 'app' | 'phone';
  title: string;
  subtitle?: string;
  countText?: string;
  tone?: 'neutral' | 'accent' | 'warning';
  theme?: string;
  accent?: string;
  interactive?: boolean;
  thumbDataUrl?: string;
}

function decodeBase64Json(raw: string): IslandPayload | null {
  try {
    if (!raw) return null;
    const b64 = raw.replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
    const binary = atob(b64 + pad);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const decoded = JSON.parse(new TextDecoder('utf-8').decode(bytes)) as Partial<IslandPayload>;
    if (!decoded.title) return null;
    return {
      id: decoded.id || `${Date.now()}`,
      kind: decoded.kind || 'message',
      title: decoded.title,
      subtitle: decoded.subtitle || '',
      countText: decoded.countText || '',
      tone: decoded.tone || 'accent',
      theme: decoded.theme || 'slate',
      accent: decoded.accent || 'blue',
      interactive: Boolean(decoded.interactive),
      thumbDataUrl: decoded.thumbDataUrl || '',
    };
  } catch {
    return null;
  }
}

function readInitialPayload(): IslandPayload | null {
  if (typeof window === 'undefined') return null;
  const raw = new URLSearchParams(window.location.search).get('data') || '';
  return decodeBase64Json(raw);
}

/**
 * Transparent always-on-top OS-level Dynamic Island window positioned dead top-center.
 * Appears smoothly even when AD Rusty is unfocused, minimized, or hidden in the system tray.
 */
export const DesktopDynamicIslandWindow: React.FC = () => {
  const [payload, setPayload] = useState<IslandPayload | null>(() => readInitialPayload());
  const [expanded, setExpanded] = useState(false);
  const [hovered, setHovered] = useState(false);
  const closeTimerRef = useRef<number | null>(null);
  const hideWindowTimerRef = useRef<number | null>(null);

  const clearTimers = () => {
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (hideWindowTimerRef.current) {
      window.clearTimeout(hideWindowTimerRef.current);
      hideWindowTimerRef.current = null;
    }
  };

  const applyTheme = useCallback((theme?: string, accent?: string) => {
    const root = document.documentElement;
    if (theme) root.setAttribute('data-theme', theme);
    if (accent) root.setAttribute('data-accent', accent);
    if (theme === 'light') {
      root.classList.remove('dark');
    } else {
      root.classList.add('dark');
    }
  }, []);

  const hideOsWindow = useCallback(() => {
    void fetch('/api/window/island', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'hide' }),
    }).catch(() => {});
  }, []);

  const dismissSmoothly = useCallback(() => {
    clearTimers();
    setExpanded(false);
    hideWindowTimerRef.current = window.setTimeout(() => {
      hideOsWindow();
    }, 440);
  }, [hideOsWindow]);

  const scheduleAutoHide = useCallback(
    (interactive: boolean) => {
      clearTimers();
      const stayMs = interactive ? 8000 : 4600;
      closeTimerRef.current = window.setTimeout(() => {
        dismissSmoothly();
      }, stayMs);
    },
    [dismissSmoothly]
  );

  // Ensure full WebView2 transparency so only the glass pill floats over other desktop apps
  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const root = document.getElementById('root');
    const prevHtmlBg = html.style.background;
    const prevBodyBg = body.style.background;
    const prevRootBg = root?.style.background || '';
    html.style.background = 'transparent';
    body.style.background = 'transparent';
    if (root) root.style.background = 'transparent';
    return () => {
      html.style.background = prevHtmlBg;
      body.style.background = prevBodyBg;
      if (root) root.style.background = prevRootBg;
    };
  }, []);

  useEffect(() => {
    if (!payload) return;
    applyTheme(payload.theme, payload.accent);
    setExpanded(false);
    const raf = window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        setExpanded(true);
      });
    });
    if (!hovered) {
      scheduleAutoHide(Boolean(payload.interactive));
    }
    return () => {
      window.cancelAnimationFrame(raf);
      clearTimers();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payload?.id]);

  // Pause auto-hide while the user hovers over the island
  useEffect(() => {
    if (!payload) return;
    if (hovered) {
      clearTimers();
    } else if (expanded) {
      scheduleAutoHide(Boolean(payload.interactive));
    }
  }, [expanded, hovered, payload, scheduleAutoHide]);

  // Listen for live updates sent to the warm cached desktop-island window
  useEffect(() => {
    const onIslandEvent = (ev: Event) => {
      const encoded = (ev as CustomEvent<string>).detail;
      const next = decodeBase64Json(encoded || '');
      if (!next) return;
      applyTheme(next.theme, next.accent);
      setPayload(next);
    };
    window.addEventListener('ad-rusty-island-event', onIslandEvent);
    return () => window.removeEventListener('ad-rusty-island-event', onIslandEvent);
  }, [applyTheme]);

  const sendDecision = (accepted: boolean | null) => {
    if (!payload) return;
    clearTimers();
    setExpanded(false);
    window.setTimeout(() => {
      void fetch('/api/window/island', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'decide',
          kind: payload.kind,
          accepted,
        }),
      }).catch(() => {});
    }, 180);
  };

  if (!payload) return null;

  const isMessage = payload.kind === 'message';
  const isInteractive = Boolean(payload.interactive);

  const Icon = isMessage
    ? MessageSquare
    : payload.kind === 'mirror' || payload.kind === 'mirror-request' || payload.kind === 'phone'
      ? MonitorSmartphone
      : payload.kind === 'pip'
        ? PictureInPicture2
        : payload.kind === 'files'
          ? FolderOpen
          : Bell;

  const iconTint =
    payload.tone === 'warning'
      ? 'text-red-400'
      : payload.tone === 'accent'
        ? 'text-[var(--accent-core)]'
        : 'text-[var(--text-secondary)]';

  return (
    <div className="w-screen h-screen bg-transparent flex items-start justify-center pt-1.5 px-3 overflow-hidden select-none pointer-events-none">
      <div
        role="status"
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onClick={() => {
          if (!isInteractive) {
            sendDecision(true);
          }
        }}
        className={`pointer-events-auto dynamic-island-pill overflow-hidden flex items-center gap-3 ${
          isInteractive ? 'rounded-[24px]' : 'rounded-full cursor-pointer'
        } ${
          expanded
            ? isInteractive
              ? 'w-[420px] max-w-[96vw] px-3.5 py-2.5 opacity-100 scale-100 translate-y-0'
              : 'w-[348px] max-w-[94vw] px-3.5 py-2 opacity-100 scale-100 translate-y-0'
            : 'w-[126px] max-w-[126px] px-2.5 py-1.5 opacity-0 scale-90 -translate-y-2'
        }`}
      >
        <div className="relative shrink-0 flex items-center justify-center">
          <div className="w-8 h-8 rounded-full bg-[var(--bg-subtle)] flex items-center justify-center">
            {isMessage ? (
              <BrandLogo size={20} />
            ) : (
              <Icon className={`w-4 h-4 ${iconTint}`} strokeWidth={2} />
            )}
          </div>
        </div>

        <div
          className={`min-w-0 flex-1 transition-opacity duration-200 ${
            expanded ? 'opacity-100 delay-75' : 'opacity-0'
          }`}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <p className="text-[12.5px] font-semibold text-[var(--text-primary)] truncate leading-tight">
              {payload.title}
            </p>
            {payload.countText && (
              <span className="shrink-0 text-[10px] font-semibold text-[var(--accent-core)]">
                · {payload.countText}
              </span>
            )}
          </div>
          {payload.subtitle && (
            <p className="text-[11px] text-[var(--text-secondary)] truncate leading-tight mt-0.5">
              {payload.subtitle}
            </p>
          )}
        </div>

        {isMessage && payload.thumbDataUrl && expanded && (
          <img
            src={payload.thumbDataUrl}
            alt=""
            className="w-9 h-9 rounded-[10px] object-cover shrink-0 bg-black/30"
          />
        )}

        {isInteractive ? (
          <div
            className={`flex items-center gap-1.5 shrink-0 transition-opacity duration-200 ${
              expanded ? 'opacity-100 delay-75' : 'opacity-0'
            }`}
          >
            <button
              type="button"
              aria-label="Decline"
              onClick={(e) => {
                e.stopPropagation();
                sendDecision(false);
              }}
              className="w-7 h-7 rounded-full bg-white/[0.1] hover:bg-red-500/25 text-[var(--text-secondary)] hover:text-red-300 flex items-center justify-center transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              aria-label="Accept"
              onClick={(e) => {
                e.stopPropagation();
                sendDecision(true);
              }}
              className="h-7 px-2.5 rounded-full btn-primary-rust text-white text-[11px] font-semibold inline-flex items-center gap-1 transition-all cursor-pointer"
            >
              <Check className="w-3 h-3" strokeWidth={2.5} />
              <span>Accept</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            aria-label="Dismiss"
            onClick={(e) => {
              e.stopPropagation();
              dismissSmoothly();
            }}
            className={`w-6 h-6 rounded-full hover:bg-white/[0.12] text-[var(--text-muted)] hover:text-[var(--text-primary)] flex items-center justify-center shrink-0 transition-all cursor-pointer ${
              expanded ? 'opacity-100' : 'opacity-0'
            }`}
          >
            <X className="w-3 h-3" />
          </button>
        )}
      </div>
    </div>
  );
};
