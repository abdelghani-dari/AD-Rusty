import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { FluentIcon, type FluentIconId } from './FluentIllustrations';

interface PromptPayload {
  kind: 'files' | 'mirror' | 'mirror-request' | 'pip' | 'window-stream' | 'message' | 'otp' | 'boost';
  style: 'island' | 'toast';
  title: string;
  subtitle: string;
  countText?: string;
  thumbDataUrl?: string;
  theme?: string;
  accent?: string;
}

function decodePromptPayload(): PromptPayload {
  try {
    const raw = new URLSearchParams(window.location.search).get('data') || '';
    if (raw) {
      const b64 = raw.replace(/-/g, '+').replace(/_/g, '/');
      const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
      const binary = atob(b64 + pad);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      const decoded = JSON.parse(new TextDecoder('utf-8').decode(bytes)) as Partial<PromptPayload>;
      if (decoded.title) {
        return {
          kind: decoded.kind || 'files',
          style: decoded.style === 'toast' ? 'toast' : 'island',
          title: decoded.title,
          subtitle: decoded.subtitle || 'Connected phone sent a request',
          countText: decoded.countText || undefined,
          thumbDataUrl: decoded.thumbDataUrl || undefined,
          theme: decoded.theme || undefined,
          accent: decoded.accent || undefined,
        };
      }
    }
  } catch {
    // Fallback
  }
  return {
    kind: 'files',
    style: 'island',
    title: 'Phone permission request',
    subtitle: 'Open AD Rusty or respond below',
  };
}

function iconIdForPromptKind(kind: PromptPayload['kind']): FluentIconId {
  switch (kind) {
    case 'message':
      return 'drop';
    case 'files':
      return 'gallery';
    case 'mirror':
    case 'mirror-request':
    case 'window-stream':
      return 'mirror';
    case 'pip':
      return 'pip';
    case 'otp':
      return 'otp';
    case 'boost':
      return 'boost';
    default:
      return 'home';
  }
}

/**
 * Outside-the-app Desktop Notification Window:
 * - In Dynamic Island mode (`style === 'island'`): Apple/Honor-style glass pill pinned top-center outside the app,
 *   smoothly growing from a compact capsule with page illustration icon, swipe up/left/right to shrink & dismiss,
 *   and click to expand directly into the matching AD Rusty page.
 * - In Classic mode (`style === 'toast'`): clean bottom-right card.
 */
export const DesktopPermissionToastWindow: React.FC = () => {
  const payload = useMemo(() => decodePromptPayload(), []);
  const isIsland = payload.style === 'island';
  const isMessage = payload.kind === 'message' || payload.kind === 'otp' || payload.kind === 'boost';
  const [stage, setStage] = useState<'enter' | 'open' | 'opening-app' | 'closing'>('enter');
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const hoveredRef = useRef(false);
  const dragStartRef = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const decidedRef = useRef(false);

  const [activeTheme, setActiveTheme] = useState<string>(payload.theme || 'slate');

  // Sync active theme & accent from payload or saved prefs so Dynamic Island/Toast match the main app
  useEffect(() => {
    let resolvedTheme = payload.theme || '';
    let resolvedAccent = payload.accent || '';
    try {
      const rawPrefs = localStorage.getItem('ad_rusty_prefs_v2');
      if (rawPrefs) {
        const parsed = JSON.parse(rawPrefs) as { appTheme?: string; accentColor?: string };
        if (!resolvedTheme && parsed.appTheme) resolvedTheme = parsed.appTheme;
        if (!resolvedAccent && parsed.accentColor) resolvedAccent = parsed.accentColor;
      }
    } catch {
      // Fallback to defaults
    }
    const finalTheme = resolvedTheme || 'slate';
    const finalAccent = resolvedAccent || 'blue';
    setActiveTheme(finalTheme);
    document.documentElement.dataset.theme = finalTheme;
    document.documentElement.dataset.accent = finalAccent;
    if (finalTheme === 'light') {
      document.documentElement.classList.remove('dark');
    } else {
      document.documentElement.classList.add('dark');
    }
  }, [payload.accent, payload.theme]);

  // Ensure transparent canvas when rendered as a floating Dynamic Island outside the app
  useEffect(() => {
    if (!isIsland) return;
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    const frame = window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => setStage('open'));
    });
    return () => window.cancelAnimationFrame(frame);
  }, [isIsland]);

  const sendDecision = useCallback(
    (accepted: boolean | null, immediate = false) => {
      if (decidedRef.current) return;
      decidedRef.current = true;
      const dispatch = () => {
        void fetch('/api/window/prompt', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'decide',
            kind: payload.kind,
            accepted,
          }),
        }).catch(() => {});
      };
      if (!isIsland || immediate) {
        dispatch();
        return;
      }
      setStage(accepted === true ? 'opening-app' : 'closing');
      window.setTimeout(dispatch, accepted === true ? 190 : 210);
    },
    [isIsland, payload.kind]
  );

  // Auto-dismiss quiet informational island pills after 6.5s (paused while hovered)
  useEffect(() => {
    if (!isIsland || !isMessage) return;
    const timer = window.setInterval(() => {
      if (!hoveredRef.current && !dragStartRef.current) {
        window.clearInterval(timer);
        sendDecision(null);
      }
    }, 6500);
    return () => window.clearInterval(timer);
  }, [isIsland, isMessage, sendDecision]);

  if (isIsland) {
    const pageIconId = iconIdForPromptKind(payload.kind);
    const isCollapsed = stage === 'enter' || stage === 'closing';
    const isExpandingToApp = stage === 'opening-app';
    const isLight = activeTheme === 'light';

    return (
      <div className="w-screen h-screen bg-transparent flex items-start justify-center pt-2 px-3 overflow-hidden select-none">
        <div
          role="status"
          onMouseEnter={() => {
            hoveredRef.current = true;
          }}
          onMouseLeave={() => {
            hoveredRef.current = false;
          }}
          onPointerDown={(e) => {
            if ((e.target as HTMLElement)?.closest('button')) return;
            dragStartRef.current = { x: e.clientX, y: e.clientY, moved: false };
            setDragging(true);
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // Ignore
            }
          }}
          onPointerMove={(e) => {
            const st = dragStartRef.current;
            if (!st) return;
            const dx = e.clientX - st.x;
            const dy = e.clientY - st.y;
            if (Math.hypot(dx, dy) > 6) st.moved = true;
            // Allow smooth swipe left, right, or up (damp downward pull)
            const clampedY = dy < 0 ? dy : dy * 0.2;
            setDragOffset({ x: dx, y: clampedY });
          }}
          onPointerUp={(e) => {
            const st = dragStartRef.current;
            dragStartRef.current = null;
            setDragging(false);
            try {
              e.currentTarget.releasePointerCapture(e.pointerId);
            } catch {
              // Ignore
            }
            if (!st) return;
            const dx = e.clientX - st.x;
            const dy = e.clientY - st.y;
            if (Math.abs(dx) > 68 || dy < -32) {
              setDragOffset({ x: dx * 1.4, y: dy < -32 ? -52 : dy });
              sendDecision(null);
            } else {
              setDragOffset({ x: 0, y: 0 });
              if (!st.moved) {
                sendDecision(true);
              }
            }
          }}
          onPointerCancel={() => {
            dragStartRef.current = null;
            setDragging(false);
            setDragOffset({ x: 0, y: 0 });
          }}
          style={{
            width: isCollapsed ? 132 : isExpandingToApp ? 416 : 396,
            transform: `translate3d(${dragOffset.x}px, ${
              isCollapsed ? -14 : dragOffset.y
            }px, 0) scale(${isCollapsed ? 0.84 : isExpandingToApp ? 1.04 : 1})`,
            opacity: isCollapsed ? 0 : 1,
            transition: dragging
              ? 'none'
              : 'width 360ms cubic-bezier(0.22, 1, 0.36, 1), transform 340ms cubic-bezier(0.22, 1, 0.36, 1), opacity 240ms ease',
            background: isLight
              ? 'linear-gradient(145deg, color-mix(in srgb, var(--accent-core, #3B82F6) 10%, rgba(255, 255, 255, 0.94)) 0%, rgba(245, 247, 252, 0.95) 100%)'
              : 'linear-gradient(145deg, color-mix(in srgb, var(--accent-core, #60A5FA) 18%, rgba(12, 15, 24, 0.92)) 0%, rgba(10, 12, 20, 0.94) 100%)',
            backdropFilter: 'blur(26px) saturate(160%)',
            WebkitBackdropFilter: 'blur(26px) saturate(160%)',
            boxShadow: isLight
              ? 'inset 0 1px 0 rgba(255, 255, 255, 0.9), 0 0 0 1px rgba(15, 23, 42, 0.1), 0 16px 34px -8px rgba(15, 23, 42, 0.22)'
              : 'inset 0 1px 0 rgba(255, 255, 255, 0.14), 0 0 0 1px rgba(255, 255, 255, 0.08), 0 16px 36px -8px rgba(0, 0, 0, 0.65)',
          }}
          className={`rounded-[28px] px-3.5 py-2.5 cursor-pointer overflow-hidden touch-none ${
            isLight ? 'text-slate-900' : 'text-white'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                isLight ? 'bg-slate-900/[0.06]' : 'bg-white/[0.08]'
              }`}
            >
              <FluentIcon id={pageIconId} size={24} />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 min-w-0">
                <p
                  className={`text-[13px] font-semibold truncate leading-tight ${
                    isLight ? 'text-slate-900' : 'text-white'
                  }`}
                >
                  {payload.title}
                </p>
                {payload.countText && (
                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-[var(--accent-soft,rgba(96,165,250,0.18))] text-[var(--accent-core,#60A5FA)] shrink-0">
                    {payload.countText}
                  </span>
                )}
              </div>
              <p
                className={`text-[11.5px] truncate leading-tight mt-0.5 ${
                  isLight ? 'text-slate-600' : 'text-white/68'
                }`}
              >
                {payload.subtitle}
              </p>
            </div>

            {isMessage && payload.thumbDataUrl ? (
              <img
                src={payload.thumbDataUrl}
                alt=""
                className="w-9 h-9 rounded-xl object-cover shrink-0 bg-black/40"
              />
            ) : !isMessage ? (
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    sendDecision(false);
                  }}
                  className={`h-8 px-2.5 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                    isLight
                      ? 'bg-slate-900/[0.08] hover:bg-slate-900/[0.14] text-slate-700'
                      : 'bg-white/[0.1] hover:bg-white/[0.18] text-white/85'
                  }`}
                >
                  Decline
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    sendDecision(true);
                  }}
                  className="h-8 px-3 rounded-full btn-primary-rust text-[11px] font-semibold text-white transition-all cursor-pointer"
                >
                  Accept
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="w-screen h-screen bg-[#0D0F16] text-white border border-white/[0.08] p-4 flex flex-col justify-between overflow-hidden select-none">
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <div className="shrink-0 flex items-center justify-center">
            <BrandLogo size={32} />
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[13px] font-semibold text-white truncate">{payload.title}</p>
            </div>
            {payload.countText && (
              <p className="text-[10.5px] font-medium text-[var(--accent-grad-from)] truncate mt-0.5">
                {payload.countText}
              </p>
            )}
            <p className="text-[11px] text-zinc-400 truncate mt-0.5">{payload.subtitle}</p>
          </div>

          {isMessage && payload.thumbDataUrl && (
            <img
              src={payload.thumbDataUrl}
              alt=""
              className="w-11 h-11 rounded-[10px] object-cover shrink-0 bg-black/40"
            />
          )}
        </div>

        <button
          type="button"
          onClick={() => sendDecision(null, true)}
          aria-label="Dismiss"
          className="w-7 h-7 rounded-lg hover:bg-white/[0.1] text-zinc-400 hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2.5 pt-2">
        <button
          type="button"
          onClick={() => sendDecision(false, true)}
          className="h-9 rounded-[10px] bg-white/[0.08] hover:bg-white/[0.13] text-xs font-medium text-zinc-200 transition-colors cursor-pointer"
        >
          {isMessage ? 'Close' : 'Refuse'}
        </button>
        <button
          type="button"
          onClick={() => sendDecision(true, true)}
          className="h-9 rounded-[10px] btn-primary-rust text-xs font-semibold text-white flex items-center justify-center transition-all cursor-pointer"
        >
          {isMessage ? 'View in App' : 'Accept'}
        </button>
      </div>
    </div>
  );
};
