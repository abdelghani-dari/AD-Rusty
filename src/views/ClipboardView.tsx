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

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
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

  // Live clipboard capture on window focus / visibility when Live Sync is enabled
  useEffect(() => {
    if (!liveSync) return;
    const captureClipboard = async () => {
      try {
        if (!document.hasFocus() || !navigator.clipboard?.readText) return;
        const text = (await navigator.clipboard.readText()).trim();
        if (text && text !== lastCapturedRef.current && text !== clipboard?.text) {
          lastCapturedRef.current = text;
          await session.pushClipboard(text);
        }
      } catch {
        // Browser may require explicit button click for clipboard read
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
    <div className="max-w-5xl mx-auto space-y-5">
      {/* Top Bento Control Bar */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5">
        {/* Source Toggle (PC / Phone) */}
        <div className="md:col-span-6 surface-card rounded-2xl p-3.5 flex items-center justify-between gap-3">
          <div className="inline-flex p-1 rounded-xl bg-[#09090B] w-full">
            <button
              type="button"
              onClick={() => setSourceFilter('pc')}
              className={`flex-1 h-9 px-3 rounded-lg text-xs font-medium flex items-center justify-center gap-2 transition-colors whitespace-nowrap ${
                sourceFilter === 'pc'
                  ? 'bg-[#1D1D24] text-white shadow-sm'
                  : 'text-zinc-500 hover:text-zinc-200'
              }`}
            >
              <Laptop className="w-4 h-4" />
              PC Clipboard
            </button>
            <button
              type="button"
              onClick={() => setSourceFilter('mobile')}
              className={`flex-1 h-9 px-3 rounded-lg text-xs font-medium flex items-center justify-center gap-2 transition-colors whitespace-nowrap ${
                sourceFilter === 'mobile'
                  ? 'bg-[#1D1D24] text-white shadow-sm'
                  : 'text-zinc-500 hover:text-zinc-200'
              }`}
            >
              <Smartphone className="w-4 h-4" />
              Phone Clipboard
            </button>
          </div>
        </div>

        {/* Live Auto-Sync Toggle + Instant Capture */}
        <div className="md:col-span-6 surface-card rounded-2xl p-3.5 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => session.toggleLiveClipboard(!liveSync)}
            className="flex items-center gap-3 text-left min-w-0"
          >
            <span
              className={`relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors ${
                liveSync ? 'bg-[#EA580C]' : 'bg-white/[0.12]'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 rounded-full bg-white shadow transform transition-transform mt-0.5 ${
                  liveSync ? 'translate-x-5.5' : 'translate-x-0.5'
                }`}
              />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-white truncate">Live Sync</p>
              <p className="text-[10px] text-zinc-500 truncate">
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
        className="surface-card rounded-2xl p-2 flex items-center gap-2"
      >
        <input
          type="text"
          value={manualDraft}
          onChange={(e) => setManualDraft(e.target.value)}
          placeholder="Paste or type text to sync across devices..."
          className="flex-1 min-w-0 h-10 px-3 bg-transparent text-sm text-white placeholder:text-zinc-500 focus:outline-none"
        />
        <RustButton type="submit" variant="secondary" size="sm" disabled={!manualDraft.trim()}>
          <Plus className="w-3.5 h-3.5" />
          Add
        </RustButton>
      </form>

      {/* Clipboard Entries Bento Grid */}
      {filteredEntries.length === 0 ? (
        <div className="min-h-[38vh] flex items-center justify-center select-none pointer-events-none">
          <Clipboard className="w-12 h-12 text-zinc-700/35" strokeWidth={1.3} />
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {filteredEntries.map((entry) => {
            const isLong = entry.text.length > 140 || entry.text.includes('\n');
            const isCopied = copiedId === entry.id;
            return (
              <div
                key={entry.id}
                className="surface-card rounded-2xl p-4 flex flex-col justify-between gap-3.5"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-500">
                    <span className="truncate">{entry.deviceName}</span>
                    <span className="font-mono tabular-nums shrink-0">{formatTime(entry.createdAt)}</span>
                  </div>

                  <p className="text-[13px] leading-relaxed text-zinc-200 whitespace-pre-wrap break-words line-clamp-3 font-sans">
                    {entry.text}
                  </p>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.05]">
                  <div className="flex items-center gap-2">
                    <RustButton
                      variant="secondary"
                      size="sm"
                      onClick={() => void handleCopy(entry.text, entry.id)}
                    >
                      {isCopied ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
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
                        View Full
                      </RustButton>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => session.deleteClipboardEntry(entry.id)}
                    aria-label="Remove clipboard entry"
                    className="w-8 h-8 rounded-lg hover:bg-red-500/15 text-zinc-500 hover:text-red-400 flex items-center justify-center transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Full-Text Viewer Bottom Sheet */}
      <ActionSheet
        open={Boolean(viewingEntry)}
        onClose={() => setViewingEntry(null)}
        title={viewingEntry ? `${viewingEntry.deviceName} · Clipboard` : 'Clipboard'}
      >
        {viewingEntry && (
          <div className="space-y-4">
            <div className="max-h-[52vh] overflow-y-auto rounded-xl bg-[#09090B] border border-white/[0.06] p-3.5">
              <p className="text-xs leading-relaxed text-zinc-200 whitespace-pre-wrap break-words select-text">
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
