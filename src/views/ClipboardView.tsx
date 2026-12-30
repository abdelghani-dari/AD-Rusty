import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Clipboard,
  Copy,
  Maximize2,
  Plus,
  Trash2,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import type { ClipboardEntry, PeerRole } from '../types/rusty';
import { ActionSheet } from '../components/ActionSheet';
import { LoadingButtonLabel } from '../components/CustomIcons';
import { ThemedIcon } from '../components/FluentIllustrations';
import { RustButton } from '../components/RustButton';
import { LiquidSwitch } from '../components/LiquidSwitch';

interface ClipboardViewProps {
  session: RustySessionApi;
  selfRole: PeerRole;
}

function formatTime24(ts: number): string {
  return new Date(ts).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export const ClipboardView: React.FC<ClipboardViewProps> = ({ session, selfRole }) => {
  const isMobile = selfRole === 'mobile';
  const [sourceFilter, setSourceFilter] = useState<'pc' | 'mobile'>(
    isMobile ? 'pc' : 'mobile'
  );
  const [manualDraft, setManualDraft] = useState('');
  const [mobileKbUnlocked, setMobileKbUnlocked] = useState(false);
  const [viewingEntry, setViewingEntry] = useState<ClipboardEntry | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const lastCapturedRef = useRef<string>('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => {
      const el = inputRef.current;
      if (!el) return;
      const active = document.activeElement as HTMLElement | null;
      if (active && active !== document.body && active !== document.documentElement) return;
      el.focus({ preventScroll: true });
    }, 90);
    return () => window.clearTimeout(t);
  }, []);

  const clipboard = session.state?.clipboard;
  const liveSync = clipboard?.liveSyncEnabled ?? true;
  const entries = clipboard?.entries ?? [];

  const filteredEntries = useMemo(
    () => entries.filter((e) => e.sourceRole === sourceFilter),
    [entries, sourceFilter]
  );

  const currentEntry = filteredEntries[0] || null;
  const historyEntries = filteredEntries.slice(1);

  // Ask remote peer (e.g., PC native Windows host) to push its current clipboard on mount
  useEffect(() => {
    session.requestRemoteClipboardSync();
  }, [session]);

  // Live clipboard capture on window focus when Live Sync is enabled
  useEffect(() => {
    if (!liveSync) return;
    const captureClipboard = async () => {
      try {
        if (!document.hasFocus() || !navigator.clipboard?.readText) return;
        const text = (await navigator.clipboard.readText()).trim();
        const normalizedLatest = (clipboard?.text || '').trim();
        if (text && text !== lastCapturedRef.current && text !== normalizedLatest) {
          lastCapturedRef.current = text;
          await session.pushClipboard(text);
        }
      } catch {
        // Browser may require explicit gesture for clipboard read
      }
    };
    window.addEventListener('focus', captureClipboard);
    return () => window.removeEventListener('focus', captureClipboard);
  }, [liveSync, clipboard?.text, session]);

  // Bidirectional Sync Now: requests remote peer's live clipboard AND pushes local clipboard if readable
  const handleSyncNow = async () => {
    setSyncing(true);
    session.requestRemoteClipboardSync();

    let pushedLocal = false;
    try {
      if (navigator.clipboard?.readText) {
        const text = (await navigator.clipboard.readText()).trim();
        const latestLocal = entries.find((e) => e.sourceRole === selfRole)?.text.trim() || '';
        if (text && text !== latestLocal) {
          lastCapturedRef.current = text;
          await session.pushClipboard(text);
          pushedLocal = true;
        }
      }
    } catch {
      // Remote sync still runs cleanly even when browser restricts local clipboard read
    }

    session.pushToast(
      pushedLocal ? 'Synced both clipboards' : 'Requested live clipboard sync',
      undefined,
      'neutral'
    );
    window.setTimeout(() => setSyncing(false), 550);
  };

  const handleManualPush = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = manualDraft.trim();
    if (!clean) return;
    setManualDraft('');
    lastCapturedRef.current = clean;
    await session.pushClipboard(clean);
    setSourceFilter(selfRole === 'mobile' ? 'mobile' : 'pc');
  };

  const handleCopy = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1500);
      session.pushToast('Copied to clipboard', undefined, 'neutral');
    } catch {
      // Ignore
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-3.5 pb-4">
      {/* Minimalist Top Bar: Neutral Segmented Switcher + Quiet Sync Row */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
        <div className="md:col-span-6 surface-card rounded-[16px] p-1.5 flex items-center">
          <div className="grid grid-cols-2 gap-1 w-full">
            <button
              type="button"
              data-snow-frost={sourceFilter === 'pc' ? 'tab' : undefined}
              onClick={() => setSourceFilter('pc')}
              className={`h-9 px-3 rounded-[11px] text-xs font-semibold flex items-center justify-center transition-all whitespace-nowrap ${
                sourceFilter === 'pc'
                  ? 'bg-[var(--bg-active-row)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              PC
            </button>
            <button
              type="button"
              data-snow-frost={sourceFilter === 'mobile' ? 'tab' : undefined}
              onClick={() => setSourceFilter('mobile')}
              className={`h-9 px-3 rounded-[11px] text-xs font-semibold flex items-center justify-center transition-all whitespace-nowrap ${
                sourceFilter === 'mobile'
                  ? 'bg-[var(--bg-active-row)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              Phone
            </button>
          </div>
        </div>

        <div className="md:col-span-6 surface-card rounded-[16px] px-3.5 py-2 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => session.toggleLiveClipboard(!liveSync)}
            className="flex items-center gap-2.5 text-left min-w-0 cursor-pointer"
          >
            <LiquidSwitch checked={liveSync} size="sm" asSpan />
            <p className="text-xs font-semibold text-[var(--text-primary)] truncate">Live Sync</p>
          </button>

          <RustButton variant="secondary" size="sm" onClick={() => void handleSyncNow()}>
            <LoadingButtonLabel loading={syncing} spinnerSize={14}>
              Sync
            </LoadingButtonLabel>
          </RustButton>
        </div>
      </div>

      {/* Minimal Quick Add Input */}
      <form
        onSubmit={handleManualPush}
        className="surface-card rounded-[16px] p-1.5 flex items-center gap-2"
      >
        <input
          ref={inputRef}
          type="text"
          dir="auto"
          inputMode={isMobile && !mobileKbUnlocked ? 'none' : 'text'}
          value={manualDraft}
          onPointerDown={() => {
            if (isMobile && !mobileKbUnlocked && inputRef.current) {
              inputRef.current.inputMode = 'text';
              setMobileKbUnlocked(true);
            }
          }}
          onTouchStart={() => {
            if (isMobile && !mobileKbUnlocked && inputRef.current) {
              inputRef.current.inputMode = 'text';
              setMobileKbUnlocked(true);
            }
          }}
          onBlur={() => {
            if (isMobile) setMobileKbUnlocked(false);
          }}
          onChange={(e) => setManualDraft(e.target.value)}
          placeholder="Paste or type text to send to clipboard..."
          className="flex-1 min-w-0 h-10 px-3 bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
        />
        <RustButton type="submit" variant="secondary" size="sm" disabled={!manualDraft.trim()}>
          <ThemedIcon kind="plus" size={16} sub fallback={<Plus className="w-3.5 h-3.5" />} />
          Send
        </RustButton>
      </form>

      {/* Current Live Clipboard + Clean History */}
      {!currentEntry ? (
        <div className="min-h-[34vh] flex flex-col items-center justify-center gap-2.5 text-center px-4">
          <div className="w-12 h-12 rounded-2xl bg-white/[0.04] flex items-center justify-center text-[var(--text-secondary)]">
            <ThemedIcon kind="clipboard" size={32} fallback={<Clipboard className="w-6 h-6" strokeWidth={1.6} />} />
          </div>
          <p className="text-xs text-[var(--text-muted)]">
            No {sourceFilter === 'pc' ? 'PC' : 'Phone'} clipboard items yet
          </p>
          <p className="text-[11px] text-[var(--text-muted)] opacity-75 max-w-xs">
            Copy anything on your {sourceFilter === 'pc' ? 'PC' : 'phone'} or tap Sync above
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Pinned Latest Entry — Minimalist Surface, No Heavy Orange Chrome */}
          <div className="surface-card rounded-[18px] p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent-core)] shrink-0" />
                <span className="text-[11px] font-medium text-[var(--text-secondary)] truncate">
                  Latest · {currentEntry.deviceName}
                </span>
              </div>
              <span className="text-[11px] font-mono tabular-nums text-[var(--text-muted)] shrink-0">
                {formatTime24(currentEntry.createdAt)}
              </span>
            </div>

            <p className="text-[13px] font-normal leading-relaxed text-[var(--text-primary)]/78 whitespace-pre-wrap break-words line-clamp-5 allow-select">
              {currentEntry.text}
            </p>

            <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-[var(--border-hairline)]">
              <div className="flex items-center gap-2">
                <RustButton
                  variant="secondary"
                  size="sm"
                  onClick={() => void handleCopy(currentEntry.text, currentEntry.id)}
                >
                  {copiedId === currentEntry.id ? (
                    <ThemedIcon kind="check" size={16} fallback={<Check className="w-3.5 h-3.5" />} />
                  ) : (
                    <ThemedIcon kind="copy" size={16} sub fallback={<Copy className="w-3.5 h-3.5" />} />
                  )}
                  {copiedId === currentEntry.id ? 'Copied' : 'Copy'}
                </RustButton>

                {(currentEntry.text.length > 140 || currentEntry.text.includes('\n')) && (
                  <RustButton
                    variant="ghost"
                    size="sm"
                    onClick={() => setViewingEntry(currentEntry)}
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                    Expand
                  </RustButton>
                )}
              </div>

              <button
                type="button"
                onClick={() => session.deleteClipboardEntry(currentEntry.id)}
                aria-label="Remove clipboard entry"
                className="w-8 h-8 rounded-lg hover:bg-[#8A3442]/30 text-[var(--text-muted)] hover:text-[#ECAAB4] flex items-center justify-center transition-colors"
              >
                <ThemedIcon kind="trash" size={16} sub fallback={<Trash2 className="w-3.5 h-3.5" />} />
              </button>
            </div>
          </div>

          {/* Deduplicated History */}
          {historyEntries.length > 0 && (
            <div className="space-y-2.5">
              <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-[var(--text-muted)] px-1">
                Recent
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {historyEntries.map((entry) => {
                  const isLong = entry.text.length > 140 || entry.text.includes('\n');
                  const isCopied = copiedId === entry.id;
                  return (
                    <div
                      key={entry.id}
                      className="surface-card rounded-[16px] p-3.5 flex flex-col justify-between gap-2.5"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                          <span className="truncate">{entry.deviceName}</span>
                          <span className="font-mono tabular-nums shrink-0">
                            {formatTime24(entry.createdAt)}
                          </span>
                        </div>

                        <p className="text-[12.5px] font-normal leading-relaxed text-[var(--text-primary)]/72 whitespace-pre-wrap break-words line-clamp-3 allow-select">
                          {entry.text}
                        </p>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border-hairline)]">
                        <div className="flex items-center gap-1.5">
                          <RustButton
                            variant="secondary"
                            size="sm"
                            onClick={() => void handleCopy(entry.text, entry.id)}
                          >
                            {isCopied ? (
                              <ThemedIcon kind="check" size={16} fallback={<Check className="w-3.5 h-3.5 text-[var(--accent-core)]" />} />
                            ) : (
                              <ThemedIcon kind="copy" size={16} sub fallback={<Copy className="w-3.5 h-3.5" />} />
                            )}
                            {isCopied ? 'Copied' : 'Copy'}
                          </RustButton>

                          {isLong && (
                            <RustButton
                              variant="ghost"
                              size="sm"
                              onClick={() => setViewingEntry(entry)}
                            >
                              <Maximize2 className="w-3.5 h-3.5" />
                              Expand
                            </RustButton>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => session.deleteClipboardEntry(entry.id)}
                          aria-label="Remove clipboard entry"
                          className="w-8 h-8 rounded-lg hover:bg-[#8A3442]/30 text-[var(--text-muted)] hover:text-[#ECAAB4] flex items-center justify-center transition-colors"
                        >
                          <ThemedIcon kind="trash" size={16} sub fallback={<Trash2 className="w-3.5 h-3.5" />} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Full-Text Viewer Bottom Sheet */}
      <ActionSheet
        open={Boolean(viewingEntry)}
        onClose={() => setViewingEntry(null)}
        title={viewingEntry ? viewingEntry.deviceName : 'Clipboard'}
        subtitle={viewingEntry ? formatTime24(viewingEntry.createdAt) : undefined}
      >
        {viewingEntry && (
          <div className="space-y-4">
            <div className="max-h-[52vh] overflow-y-auto rounded-[14px] bg-[var(--bg-input)] border border-[var(--border-hairline)] p-3.5">
              <p className="text-xs leading-relaxed text-[var(--text-primary)] whitespace-pre-wrap break-words allow-select">
                {viewingEntry.text}
              </p>
            </div>
            <RustButton
              variant="primary"
              size="lg"
              fullWidth
              onClick={() => {
                void handleCopy(viewingEntry.text, viewingEntry.id);
                setViewingEntry(null);
              }}
            >
              <ThemedIcon kind="copy" size={17} fallback={<Copy className="w-4 h-4" />} />
              Copy Full Text
            </RustButton>
          </div>
        )}
      </ActionSheet>
    </div>
  );
};
