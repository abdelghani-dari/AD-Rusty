import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Clipboard,
  Copy,
  Laptop,
  Maximize2,
  Plus,
  RefreshCw,
  Smartphone,
  Trash2,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import type { ClipboardEntry, PeerRole } from '../types/rusty';
import { ActionSheet } from '../components/ActionSheet';
import { RustButton } from '../components/RustButton';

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
  const [sourceFilter, setSourceFilter] = useState<'pc' | 'mobile'>(
    selfRole === 'mobile' ? 'pc' : 'mobile'
  );
  const [manualDraft, setManualDraft] = useState('');
  const [viewingEntry, setViewingEntry] = useState<ClipboardEntry | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const lastCapturedRef = useRef<string>('');

  const clipboard = session.state?.clipboard;
  const liveSync = clipboard?.liveSyncEnabled ?? true;
  const entries = clipboard?.entries ?? [];

  const filteredEntries = useMemo(
    () => entries.filter((e) => e.sourceRole === sourceFilter),
    [entries, sourceFilter]
  );

  const currentEntry = filteredEntries[0] || null;
  const historyEntries = filteredEntries.slice(1);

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

  const handleCaptureNow = async () => {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) {
        session.pushToast('Clipboard is empty', undefined, 'neutral');
        return;
      }
      lastCapturedRef.current = text;
      await session.pushClipboard(text);
      setSourceFilter(selfRole === 'mobile' ? 'mobile' : 'pc');
      session.pushToast('Clipboard synced', undefined, 'accent');
    } catch {
      session.pushToast('Paste below to sync clipboard', undefined, 'neutral');
    }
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
    <div className="max-w-5xl mx-auto space-y-4 pb-4">
      {/* Top Control Bar */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
        {/* Source Toggle (PC / Phone) */}
        <div className="md:col-span-6 surface-card rounded-[18px] p-2.5 flex items-center">
          <div className="inline-flex p-1 rounded-[13px] bg-[var(--bg-input)] w-full">
            <button
              type="button"
              onClick={() => setSourceFilter('pc')}
              className={`flex-1 h-9 px-3 rounded-[10px] text-xs font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap ${
                sourceFilter === 'pc'
                  ? 'bg-[#EA580C] text-white'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Laptop className="w-4 h-4" />
              PC Clipboard
            </button>
            <button
              type="button"
              onClick={() => setSourceFilter('mobile')}
              className={`flex-1 h-9 px-3 rounded-[10px] text-xs font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap ${
                sourceFilter === 'mobile'
                  ? 'bg-[#EA580C] text-white'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Smartphone className="w-4 h-4" />
              Phone Clipboard
            </button>
          </div>
        </div>

        {/* Live Auto-Sync Toggle + Instant Capture */}
        <div className="md:col-span-6 surface-card rounded-[18px] px-4 py-2.5 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => session.toggleLiveClipboard(!liveSync)}
            className="flex items-center gap-3 text-left min-w-0"
          >
            <span
              className={`relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors ${
                liveSync ? 'bg-[#EA580C]' : 'bg-zinc-500/30'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 rounded-full bg-white shadow transform transition-transform mt-0.5 ${
                  liveSync ? 'translate-x-5.5' : 'translate-x-0.5'
                }`}
              />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[var(--text-primary)] truncate">Live Sync</p>
              <p className="text-[10.5px] text-[var(--text-muted)] truncate">
                {liveSync ? 'Realtime PC ↔ Phone' : 'Paused'}
              </p>
            </div>
          </button>

          <RustButton variant="primary" size="sm" onClick={() => void handleCaptureNow()}>
            <RefreshCw className="w-3.5 h-3.5" />
            Sync Now
          </RustButton>
        </div>
      </div>

      {/* Quick Paste / Push Input */}
      <form
        onSubmit={handleManualPush}
        className="surface-card rounded-[18px] p-2 flex items-center gap-2"
      >
        <input
          type="text"
          value={manualDraft}
          onChange={(e) => setManualDraft(e.target.value)}
          placeholder="Paste or type text to sync across devices..."
          className="flex-1 min-w-0 h-10 px-3 bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
        />
        <RustButton type="submit" variant="secondary" size="sm" disabled={!manualDraft.trim()}>
          <Plus className="w-3.5 h-3.5" />
          Add
        </RustButton>
      </form>

      {/* Current Live Clipboard + Deduplicated History */}
      {!currentEntry ? (
        <div className="min-h-[36vh] flex flex-col items-center justify-center gap-2 select-none pointer-events-none">
          <Clipboard className="w-11 h-11 text-zinc-600/40" strokeWidth={1.3} />
          <p className="text-xs text-[var(--text-muted)]">No clipboard items yet</p>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Pinned Current Live Clipboard Card */}
          <div className="surface-card rounded-[20px] p-4 sm:p-5 relative overflow-hidden">
            <div className="absolute left-0 top-4 bottom-4 w-1 rounded-r-full bg-[#EA580C]" />
            <div className="pl-2.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#EA580C]">
                    Current
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)] truncate">
                    · {currentEntry.deviceName}
                  </span>
                </div>
                <span className="text-[11px] font-mono tabular-nums text-[var(--text-muted)] shrink-0">
                  {formatTime24(currentEntry.createdAt)}
                </span>
              </div>

              <p className="text-[14px] leading-relaxed text-[var(--text-primary)] whitespace-pre-wrap break-words line-clamp-4">
                {currentEntry.text}
              </p>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border-hairline)]">
                <div className="flex items-center gap-2">
                  <RustButton
                    variant="primary"
                    size="sm"
                    onClick={() => void handleCopy(currentEntry.text, currentEntry.id)}
                  >
                    {copiedId === currentEntry.id ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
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
                  className="w-8 h-8 rounded-lg hover:bg-[#DC2626] text-[var(--text-muted)] hover:text-white flex items-center justify-center transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Deduplicated History */}
          {historyEntries.length > 0 && (
            <div className="space-y-2.5">
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)] px-1">
                History
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {historyEntries.map((entry) => {
                  const isLong = entry.text.length > 140 || entry.text.includes('\n');
                  const isCopied = copiedId === entry.id;
                  return (
                    <div
                      key={entry.id}
                      className="surface-card rounded-[18px] p-4 flex flex-col justify-between gap-3"
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                          <span className="truncate">{entry.deviceName}</span>
                          <span className="font-mono tabular-nums shrink-0">
                            {formatTime24(entry.createdAt)}
                          </span>
                        </div>

                        <p className="text-[13px] leading-relaxed text-[var(--text-primary)] whitespace-pre-wrap break-words line-clamp-3">
                          {entry.text}
                        </p>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border-hairline)]">
                        <div className="flex items-center gap-2">
                          <RustButton
                            variant="secondary"
                            size="sm"
                            onClick={() => void handleCopy(entry.text, entry.id)}
                          >
                            {isCopied ? (
                              <Check className="w-3.5 h-3.5 text-[#EA580C]" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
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
                          className="w-8 h-8 rounded-lg hover:bg-[#DC2626] text-[var(--text-muted)] hover:text-white flex items-center justify-center transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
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
              <p className="text-xs leading-relaxed text-[var(--text-primary)] whitespace-pre-wrap break-words select-text">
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
              <Copy className="w-4 h-4" />
              Copy Full Text
            </RustButton>
          </div>
        )}
      </ActionSheet>
    </div>
  );
};
