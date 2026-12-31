import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, Check, FolderOpen, MessageSquare, MonitorSmartphone, PictureInPicture2, X } from 'lucide-react';
import { BrandLogo } from './BrandLogo';

interface IslandPayload {
  id: string;
  kind: 'message' | 'mirror' | 'mirror-request' | 'window' | 'pip' | 'files' | 'app' | 'phone';
  title: string;
  subtitle?: string;
  countText?: string;
  tone?: 'neutral' | 'accent' | 'warning';
  theme?: string;
  accent?: string;
  interactive?: boolean;
  thumbDataUrl?: string;
}

type IslandPhase = 'hidden' | 'circle' | 'expanded';

const ISLAND_HEIGHT = 52;
const ISLAND_CIRCLE_WIDTH = 52;
const ISLAND_INFO_WIDTH = 368;
const ISLAND_INTERACTIVE_WIDTH = 444;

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
 * - Fixed 52px height at ALL times (never animates height).
 * - True Apple-style 3-stage morph: circle pop-in -> pure width grow -> width shrink to circle -> circle pop-out.
 * - Instant zero-delay multi-message updates: never hides or collapses when rapid messages arrive.
 */
export const DesktopDynamicIslandWindow: React.FC = () => {
  const [payload, setPayload] = useState<IslandPayload | null>(() => readInitialPayload());
  const [phase, setPhase] = useState<IslandPhase>('hidden');
  const [msgCount, setMsgCount] = useState(1);
  const [badgePulse, setBadgePulse] = useState(false);
  const [hovered, setHovered] = useState(false);

  const phaseRef = useRef<IslandPhase>('hidden');
  const payloadRef = useRef<IslandPayload | null>(payload);
  const hoveredRef = useRef(false);
  const seqRef = useRef(0);
  const stayTimerRef = useRef<number | null>(null);
  const shrinkTimerRef = useRef<number | null>(null);
  const hideWinTimerRef = useRef<number | null>(null);
  const pulseTimerRef = useRef<number | null>(null);
  const openRaf1Ref = useRef<number | null>(null);
  const openRaf2Ref = useRef<number | null>(null);

  phaseRef.current = phase;
  payloadRef.current = payload;
  hoveredRef.current = hovered;

  const clearTimers = useCallback(() => {
    if (stayTimerRef.current !== null) {
      window.clearTimeout(stayTimerRef.current);
      stayTimerRef.current = null;
    }
    if (shrinkTimerRef.current !== null) {
      window.clearTimeout(shrinkTimerRef.current);
      shrinkTimerRef.current = null;
    }
    if (hideWinTimerRef.current !== null) {
      window.clearTimeout(hideWinTimerRef.current);
      hideWinTimerRef.current = null;
    }
    if (openRaf1Ref.current !== null) {
      window.cancelAnimationFrame(openRaf1Ref.current);
      openRaf1Ref.current = null;
    }
    if (openRaf2Ref.current !== null) {
      window.cancelAnimationFrame(openRaf2Ref.current);
      openRaf2Ref.current = null;
    }
  }, []);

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

  const startClosing = useCallback(() => {
    clearTimers();
    const mySeq = ++seqRef.current;
    // Stage 1: shrink width smoothly down to exact 52x52 circle (height stays fixed at 52px)
    setPhase('circle');
    shrinkTimerRef.current = window.setTimeout(() => {
      if (seqRef.current !== mySeq) return;
      // Stage 2: circle pop-out
      setPhase('hidden');
      hideWinTimerRef.current = window.setTimeout(() => {
        if (seqRef.current !== mySeq) return;
        setMsgCount(1);
        setPayload(null);
        hideOsWindow();
      }, 220);
    }, 310);
  }, [clearTimers, hideOsWindow]);

  const scheduleAutoClose = useCallback(
    (interactive: boolean) => {
      if (stayTimerRef.current !== null) {
        window.clearTimeout(stayTimerRef.current);
        stayTimerRef.current = null;
      }
      if (hoveredRef.current) return;
      const stayMs = interactive ? 15000 : 7500;
      stayTimerRef.current = window.setTimeout(() => {
        startClosing();
      }, stayMs);
    },
    [startClosing]
  );

  const presentPayload = useCallback(
    (next: IslandPayload) => {
      applyTheme(next.theme, next.accent);
      const prev = payloadRef.current;
      const curPhase = phaseRef.current;
      const isSameId = Boolean(prev && prev.id && next.id && prev.id === next.id);
      const isChainedMessage =
        !isSameId &&
        curPhase !== 'hidden' &&
        prev?.kind === 'message' &&
        next.kind === 'message';

      // Cancel any in-flight close animation immediately
      clearTimers();
      seqRef.current++;

      if (isSameId) {
        // Seamless enrichment (e.g. Rust instant alert upgraded with decrypted text/thumbnail)
        setPayload({
          ...prev!,
          ...next,
          subtitle: next.subtitle || prev!.subtitle,
          thumbDataUrl: next.thumbDataUrl || prev!.thumbDataUrl,
        });
      } else {
        setPayload(next);
        if (isChainedMessage) {
          setMsgCount((c) => c + 1);
          setBadgePulse(true);
          if (pulseTimerRef.current !== null) window.clearTimeout(pulseTimerRef.current);
          pulseTimerRef.current = window.setTimeout(() => setBadgePulse(false), 320);
        } else {
          setMsgCount(1);
        }
      }

      if (curPhase === 'expanded') {
        // Already open — NEVER collapse or hide! Just refresh content & extend stay timer
        scheduleAutoClose(Boolean(next.interactive));
        return;
      }

      if (curPhase === 'circle') {
        // Already visible as circle (mid-close) — smoothly grow width straight back out
        openRaf1Ref.current = window.requestAnimationFrame(() => {
          setPhase('expanded');
        });
        scheduleAutoClose(Boolean(next.interactive));
        return;
      }

      // Fresh open: pop in circle -> next frame grow width ONLY
      setPhase('circle');
      openRaf1Ref.current = window.requestAnimationFrame(() => {
        openRaf2Ref.current = window.requestAnimationFrame(() => {
          setPhase('expanded');
        });
      });
      scheduleAutoClose(Boolean(next.interactive));
    },
    [applyTheme, clearTimers, scheduleAutoClose]
  );

  // Full WebView2 transparency so only the floating pill renders over Windows desktop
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
      clearTimers();
      if (pulseTimerRef.current !== null) window.clearTimeout(pulseTimerRef.current);
    };
  }, [clearTimers]);

  // Animate initial query-param payload (if opened with initial data)
  useEffect(() => {
    const init = readInitialPayload();
    if (init) {
      presentPayload(init);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Listen for instant zero-delay events pushed to the pre-warmed OS island window
  useEffect(() => {
    const onIslandEvent = (ev: Event) => {
      const encoded = (ev as CustomEvent<string>).detail;
      const next = decodeBase64Json(encoded || '');
      if (!next) return;
      presentPayload(next);
    };
    const onIslandForceHide = () => {
      if (phaseRef.current !== 'hidden') {
        startClosing();
      }
    };
    window.addEventListener('ad-rusty-island-event', onIslandEvent);
    window.addEventListener('ad-rusty-island-hide', onIslandForceHide);
    return () => {
      window.removeEventListener('ad-rusty-island-event', onIslandEvent);
      window.removeEventListener('ad-rusty-island-hide', onIslandForceHide);
    };
  }, [presentPayload, startClosing]);

  // Pause auto-close while hovered; resume when pointer leaves
  useEffect(() => {
    if (!payload) return;
    if (hovered) {
      if (stayTimerRef.current !== null) {
        window.clearTimeout(stayTimerRef.current);
        stayTimerRef.current = null;
      }
    } else if (phase === 'expanded') {
      scheduleAutoClose(Boolean(payload.interactive));
    }
  }, [hovered, payload, phase, scheduleAutoClose]);

  const sendDecision = (accepted: boolean | null) => {
    const current = payloadRef.current;
    if (!current) return;
    clearTimers();
    const mySeq = ++seqRef.current;
    setPhase('circle');
    shrinkTimerRef.current = window.setTimeout(() => {
      if (seqRef.current !== mySeq) return;
      setPhase('hidden');
      hideWinTimerRef.current = window.setTimeout(() => {
        if (seqRef.current !== mySeq) return;
        setMsgCount(1);
        setPayload(null);
        void fetch('/api/window/island', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'decide',
            kind: current.kind,
            accepted,
          }),
        }).catch(() => {});
      }, 200);
    }, 280);
  };

  if (!payload) return null;

  const isMessage = payload.kind === 'message';
  const isInteractive = Boolean(payload.interactive);
  const isExpanded = phase === 'expanded';
  const isHidden = phase === 'hidden';

  const targetWidth = isExpanded
    ? isInteractive
      ? ISLAND_INTERACTIVE_WIDTH
      : ISLAND_INFO_WIDTH
    : ISLAND_CIRCLE_WIDTH;

  const Icon = isMessage
    ? MessageSquare
    : payload.kind === 'mirror' || payload.kind === 'mirror-request' || payload.kind === 'window' || payload.kind === 'phone'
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

  const badgeLabel = msgCount > 1 ? String(msgCount) : '';

  return (
    <div className="w-screen h-screen bg-transparent flex items-start justify-center pt-2 px-3 overflow-hidden select-none pointer-events-none">
      <div
        role="status"
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onClick={() => {
          if (!isInteractive) {
            sendDecision(true);
          }
        }}
        style={{
          width: `${targetWidth}px`,
          height: `${ISLAND_HEIGHT}px`,
          minHeight: `${ISLAND_HEIGHT}px`,
          maxHeight: `${ISLAND_HEIGHT}px`,
          transform: `scale(${isHidden ? 0.5 : 1})`,
          opacity: isHidden ? 0 : 1,
          transition: isExpanded
            ? 'width 400ms cubic-bezier(0.22, 1.16, 0.36, 1), transform 260ms cubic-bezier(0.22, 1.25, 0.36, 1), opacity 180ms ease-out'
            : isHidden
              ? 'transform 200ms cubic-bezier(0.4, 0, 1, 1), opacity 170ms ease-in, width 240ms cubic-bezier(0.4, 0, 0.2, 1)'
              : 'width 300ms cubic-bezier(0.4, 0, 0.2, 1), transform 240ms cubic-bezier(0.22, 1.25, 0.36, 1), opacity 180ms ease-out',
        }}
        className={`pointer-events-auto dynamic-island-pill rounded-full relative flex items-center overflow-hidden ${
          !isInteractive ? 'cursor-pointer' : ''
        }`}
      >
        {/* Left circular icon anchor — stays centered cleanly when shrunk to a 52x52 circle */}
        <div className="w-[52px] h-[52px] flex items-center justify-center shrink-0 relative">
          <div className="w-9 h-9 rounded-full bg-white/[0.08] flex items-center justify-center">
            {isMessage ? (
              <BrandLogo size={21} />
            ) : (
              <Icon className={`w-[18px] h-[18px] ${iconTint}`} strokeWidth={2} />
            )}
          </div>
          {isMessage && badgeLabel && (
            <span
              style={{
                transform: `scale(${badgePulse ? 1.22 : 1})`,
                transition: 'transform 220ms cubic-bezier(0.22, 1.35, 0.36, 1)',
              }}
              className="absolute top-1.5 right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-red-500 text-white text-[9px] font-bold flex items-center justify-center shadow"
            >
              {badgeLabel}
            </span>
          )}
        </div>

        {/* Expanding horizontal content lane — clipped smoothly by fixed-height pill */}
        <div
          className={`min-w-0 flex-1 flex items-center gap-2.5 pr-3 h-full overflow-hidden transition-opacity duration-200 ${
            isExpanded ? 'opacity-100 delay-[90ms]' : 'opacity-0 pointer-events-none'
          }`}
        >
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <p className="text-[12.5px] font-semibold text-[var(--text-primary)] truncate leading-tight whitespace-nowrap">
                {payload.title}
              </p>
              {msgCount === 1 && payload.countText && (
                <span className="shrink-0 text-[10px] font-semibold text-[var(--accent-core)] whitespace-nowrap">
                  · {payload.countText}
                </span>
              )}
            </div>
            {payload.subtitle && (
              <p className="text-[11px] text-[var(--text-secondary)] truncate leading-tight mt-0.5 whitespace-nowrap">
                {payload.subtitle}
              </p>
            )}
          </div>

          {isMessage && payload.thumbDataUrl && (
            <img
              src={payload.thumbDataUrl}
              alt=""
              className="w-8 h-8 rounded-[9px] object-cover shrink-0 bg-black/30"
            />
          )}

          {isInteractive ? (
            <div className="flex items-center gap-1.5 shrink-0">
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
                className="h-7 px-3 rounded-full btn-primary-rust text-white text-[11px] font-semibold inline-flex items-center gap-1 transition-all cursor-pointer whitespace-nowrap"
              >
                <Check className="w-3 h-3" strokeWidth={2.5} />
                <span>{payload.kind === 'window' ? 'Share' : 'Accept'}</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              aria-label="Dismiss"
              onClick={(e) => {
                e.stopPropagation();
                startClosing();
              }}
              className="w-6 h-6 rounded-full hover:bg-white/[0.12] text-[var(--text-muted)] hover:text-[var(--text-primary)] flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
