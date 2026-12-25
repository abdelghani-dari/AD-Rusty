import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import type { HandoffItem, HandoffKind, PeerRole } from '../types/rusty';
import {
  formatSecondsClock,
  isYouTubeUrl,
  parseClockToSeconds,
  parseHandoffInput,
} from '../lib/smartDetectors';
import { getAndroidNativeBridge } from '../lib/nativePermissions';
import { RustButton } from '../components/RustButton';

interface HandoffViewProps {
  session: RustySessionApi;
  selfRole: PeerRole;
}

const AUTO_OPEN_KEY = 'ad_rusty_handoff_auto_open_v1';

function readAutoOpenPref(): boolean {
  try {
    const raw = localStorage.getItem(AUTO_OPEN_KEY);
    return raw === null ? true : raw === '1';
  } catch {
    return true;
  }
}

function formatAgo(ts: number): string {
  const diff = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diff < 60) return 'Now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h`;
  return new Date(ts).toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function kindLabel(kind: HandoffKind): string {
  switch (kind) {
    case 'youtube':
      return 'YouTube';
    case 'maps':
      return 'Maps';
    case 'pdf':
      return 'PDF';
    case 'file':
      return 'File';
    case 'article':
      return 'Article';
    default:
      return 'Link';
  }
}

function extractHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export const HandoffView: React.FC<HandoffViewProps> = ({ session, selfRole }) => {
  const isMobile = selfRole === 'mobile';
  const targetRole: 'pc' | 'mobile' = isMobile ? 'pc' : 'mobile';
  const targetLabel = isMobile ? 'PC' : 'Phone';

  const [rawUrl, setRawUrl] = useState('');
  const [mobileKbUnlocked, setMobileKbUnlocked] = useState(false);
  const [customTitle, setCustomTitle] = useState('');
  const [timestampInput, setTimestampInput] = useState('');
  const [autoOpen, setAutoOpen] = useState<boolean>(() => readAutoOpenPref());
  const [clipNotice, setClipNotice] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const urlInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => {
      const el = urlInputRef.current;
      if (!el) return;
      const active = document.activeElement as HTMLElement | null;
      if (active && active !== document.body && active !== document.documentElement) return;
      el.focus({ preventScroll: true });
    }, 90);
    return () => window.clearTimeout(t);
  }, []);

  const handoffs = session.state?.handoffs || [];

  const parsedPreview = useMemo(
    () => parseHandoffInput(rawUrl, customTitle, timestampInput),
    [rawUrl, customTitle, timestampInput]
  );

  const showTimestampField = useMemo(
    () => Boolean(parsedPreview && isYouTubeUrl(parsedPreview.url)),
    [parsedPreview]
  );

  const toggleAutoOpen = () => {
    const next = !autoOpen;
    setAutoOpen(next);
    try {
      localStorage.setItem(AUTO_OPEN_KEY, next ? '1' : '0');
    } catch {
      // Ignore
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseHandoffInput(rawUrl, customTitle, timestampInput);
    if (!parsed) {
      setClipNotice('Paste a valid web link.');
      window.setTimeout(() => setClipNotice(null), 2400);
      return;
    }
    session.sendHandoff({
      url: parsed.url,
      title: parsed.title,
      kind: parsed.kind,
      timestampSec: parsed.timestampSec,
      targetRole,
      autoOpen,
    });
    setRawUrl('');
    setCustomTitle('');
    setTimestampInput('');
  };

  const handleContinueFromClipboard = async () => {
    try {
      const nativeClip = getAndroidNativeBridge()?.readClipboardText?.() || '';
      const text = nativeClip.trim()
        ? nativeClip
        : (await navigator.clipboard?.readText?.()) || session.state?.clipboard.text || '';
      const parsed = parseHandoffInput(text);
      if (!parsed) {
        setClipNotice('No link found in clipboard.');
        window.setTimeout(() => setClipNotice(null), 2200);
        return;
      }
      session.sendHandoff({
        url: parsed.url,
        title: parsed.title,
        kind: parsed.kind,
        timestampSec: parsed.timestampSec,
        targetRole,
        autoOpen,
      });
    } catch {
      const fallback = parseHandoffInput(session.state?.clipboard.text || '');
      if (fallback) {
        session.sendHandoff({
          url: fallback.url,
          title: fallback.title,
          kind: fallback.kind,
          timestampSec: fallback.timestampSec,
          targetRole,
          autoOpen,
        });
      } else {
        setClipNotice('No link found in clipboard.');
        window.setTimeout(() => setClipNotice(null), 2200);
      }
    }
  };

  const openOnThisDevice = (item: HandoffItem) => {
    if (isMobile) {
      const opened = getAndroidNativeBridge()?.openExternalUrl?.(item.url);
      if (opened) return;
    } else {
      void fetch(`${session.serverOrigin || ''}/api/handoff/open`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: item.url }),
      }).catch(() => {});
    }
    const anchor = document.createElement('a');
    anchor.href = item.url;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    anchor.click();
  };

  const copyHandoffLink = async (item: HandoffItem) => {
    if (isMobile) {
      getAndroidNativeBridge()?.writeClipboardText?.(item.url);
    }
    try {
      await navigator.clipboard?.writeText(item.url);
    } catch {
      // Ignore
    }
    setCopiedId(item.id);
    session.pushToast('Link copied', item.title, 'neutral');
    window.setTimeout(() => setCopiedId((prev) => (prev === item.id ? null : prev)), 1600);
  };

  return (
    <div className="max-w-2xl mx-auto space-y-4 pb-6">
      {/* Ultra-Minimal Handoff Card */}
      <section className="surface-card rounded-[20px] p-4 sm:p-5 space-y-3.5">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-[15px] font-semibold tracking-tight text-[var(--text-primary)]">
              Continue on {targetLabel}
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Open links directly on your {targetLabel.toLowerCase()}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleContinueFromClipboard()}
            className="h-8 px-3 rounded-lg bg-[var(--bg-subtle)] hover:brightness-110 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] shrink-0 transition-all cursor-pointer"
          >
            Paste
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="space-y-2">
            <div className="relative">
              <input
                ref={urlInputRef}
                type="text"
                dir="auto"
                inputMode={isMobile && !mobileKbUnlocked ? 'none' : 'url'}
                value={rawUrl}
                onPointerDown={() => {
                  if (isMobile && !mobileKbUnlocked && urlInputRef.current) {
                    urlInputRef.current.inputMode = 'url';
                    setMobileKbUnlocked(true);
                  }
                }}
                onTouchStart={() => {
                  if (isMobile && !mobileKbUnlocked && urlInputRef.current) {
                    urlInputRef.current.inputMode = 'url';
                    setMobileKbUnlocked(true);
                  }
                }}
                onBlur={() => {
                  if (isMobile) setMobileKbUnlocked(false);
                }}
                onChange={(e) => {
                  const val = e.target.value;
                  setRawUrl(val);
                  const detected = parseHandoffInput(val);
                  if (detected?.timestampSec && !timestampInput) {
                    setTimestampInput(formatSecondsClock(detected.timestampSec));
                  }
                }}
                placeholder="Paste link..."
                className="w-full h-11 pl-3.5 pr-9 rounded-xl bg-[var(--bg-input)] border border-[var(--border-hairline)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:bg-[var(--bg-active-row)] focus:border-[var(--text-primary)]/25 transition-colors"
              />
              {rawUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setRawUrl('');
                    setCustomTitle('');
                    setTimestampInput('');
                  }}
                  aria-label="Clear link"
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {showTimestampField && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={timestampInput}
                  onChange={(e) => setTimestampInput(e.target.value)}
                  placeholder="Start time (e.g. 14:32)"
                  className="w-full h-10 px-3 rounded-xl bg-[var(--bg-input)] border border-[var(--border-hairline)] text-xs font-mono text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:bg-[var(--bg-active-row)] focus:border-[var(--text-primary)]/25 transition-colors"
                />
                <input
                  type="text"
                  value={customTitle}
                  onChange={(e) => setCustomTitle(e.target.value)}
                  placeholder="Label (optional)"
                  className="w-full h-10 px-3 rounded-xl bg-[var(--bg-input)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:bg-[var(--bg-active-row)] focus:border-[var(--text-primary)]/25 transition-colors"
                />
              </div>
            )}
          </div>

          {parsedPreview && (
            <div className="rounded-xl bg-[var(--bg-subtle)] px-3.5 py-2.5 min-w-0">
              <p className="text-xs font-semibold text-[var(--text-primary)] truncate">
                {parsedPreview.title}
              </p>
              <p className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                {kindLabel(parsedPreview.kind)} · {extractHost(parsedPreview.url)}
                {parsedPreview.timestampSec
                  ? ` · ${formatSecondsClock(parsedPreview.timestampSec)}`
                  : ''}
              </p>
            </div>
          )}

          {clipNotice && <p className="text-xs text-[var(--text-secondary)] px-0.5">{clipNotice}</p>}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--border-hairline)]">
            <button
              type="button"
              role="switch"
              aria-checked={autoOpen}
              onClick={toggleAutoOpen}
              className="flex items-center gap-2.5 text-left cursor-pointer"
            >
              <span
                className={`relative inline-flex h-[22px] w-10 shrink-0 rounded-full transition-colors ${
                  autoOpen ? 'bg-[#EA580C]' : 'bg-zinc-500/30'
                }`}
              >
                <span
                  className={`inline-block h-[18px] w-[18px] rounded-full bg-white shadow transform transition-transform mt-0.5 ${
                    autoOpen ? 'translate-x-[20px]' : 'translate-x-0.5'
                  }`}
                />
              </span>
              <span className="text-xs text-[var(--text-secondary)]">Auto-open</span>
            </button>

            <RustButton
              type="submit"
              variant="primary"
              size="md"
              disabled={!parsedPreview}
            >
              Open on {targetLabel}
            </RustButton>
          </div>
        </form>
      </section>

      {/* Recent Links */}
      <section className="space-y-2">
        <div className="flex items-center justify-between px-1">
          <h3 className="text-xs font-semibold text-[var(--text-secondary)]">
            Recent Links{handoffs.length > 0 ? ` (${handoffs.length})` : ''}
          </h3>
          {handoffs.length > 0 && (
            <button
              type="button"
              onClick={() => session.clearHandoffs()}
              className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              Clear
            </button>
          )}
        </div>

        {handoffs.length === 0 ? (
          <div className="surface-card rounded-[18px] py-7 px-5 text-center">
            <p className="text-xs text-[var(--text-muted)]">No recent links</p>
          </div>
        ) : (
          <div className="rounded-[18px] surface-card divide-y divide-[var(--border-hairline)] overflow-hidden">
            {handoffs.map((item) => {
              const effectiveSec =
                item.timestampSec ??
                parseClockToSeconds(
                  (() => {
                    try {
                      return new URL(item.url).searchParams.get('t') || '';
                    } catch {
                      return '';
                    }
                  })()
                );
              return (
                <div
                  key={item.id}
                  className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-[var(--bg-subtle)]/35 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => openOnThisDevice(item)}
                    className="min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <p className="text-[13.5px] font-medium text-[var(--text-primary)] truncate">
                      {item.title}
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                      {extractHost(item.url)}
                      {effectiveSec ? ` · ${formatSecondsClock(effectiveSec)}` : ''}
                      {` · ${formatAgo(item.createdAt)}`}
                    </p>
                  </button>

                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => openOnThisDevice(item)}
                      title="Open here"
                      aria-label="Open link"
                      className="w-8 h-8 rounded-lg hover:bg-[var(--bg-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)] flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void copyHandoffLink(item)}
                      title="Copy link"
                      aria-label="Copy link"
                      className="w-8 h-8 rounded-lg hover:bg-[var(--bg-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)] flex items-center justify-center transition-colors cursor-pointer"
                    >
                      {copiedId === item.id ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        session.sendHandoff({
                          url: item.url,
                          title: item.title,
                          kind: item.kind,
                          timestampSec: item.timestampSec,
                          targetRole,
                          autoOpen,
                        })
                      }
                      title={`Send to ${targetLabel}`}
                      aria-label={`Send to ${targetLabel}`}
                      className="w-8 h-8 rounded-lg hover:bg-[var(--bg-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)] flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => session.deleteHandoff(item.id)}
                      aria-label="Delete link"
                      className="w-8 h-8 rounded-lg hover:bg-[var(--bg-subtle)] text-[var(--text-muted)] hover:text-red-400 flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
