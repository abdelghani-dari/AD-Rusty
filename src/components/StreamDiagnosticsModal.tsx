import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { Check, Copy, Info, Send, Trash2, X } from 'lucide-react';
import { streamDiagnostics } from '../lib/streamEngine';
import { useBackHandler } from '../hooks/useBackStack';

interface StreamDiagnosticsModalProps {
  open: boolean;
  onClose: () => void;
  onSendToPc?: (reportText: string) => void;
}

export const StreamDiagnosticsModal: React.FC<StreamDiagnosticsModalProps> = ({
  open,
  onClose,
  onSendToPc,
}) => {
  const snap = useSyncExternalStore(
    streamDiagnostics.subscribe,
    streamDiagnostics.getSnapshot,
    streamDiagnostics.getSnapshot
  );
  const [copied, setCopied] = useState(false);
  const [sentToPc, setSentToPc] = useState(false);

  useBackHandler(open, onClose);

  useEffect(() => {
    if (!open) {
      setCopied(false);
      setSentToPc(false);
    }
  }, [open]);

  if (!open) return null;

  const reportText = streamDiagnostics.formatReport();

  const handleCopy = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(reportText);
      } else {
        throw new Error('clipboard unavailable');
      }
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = reportText;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        // Ignore fallback failure
      }
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleSend = () => {
    if (!onSendToPc) return;
    onSendToPc(reportText);
    setSentToPc(true);
    window.setTimeout(() => setSentToPc(false), 1800);
  };

  return (
    <div
      className="fixed inset-0 z-[220] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Stream diagnostics"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[82dvh] rounded-[20px] surface-card border border-[var(--border-hairline)] shadow-2xl flex flex-col overflow-hidden"
      >
        <div className="px-4 py-3.5 border-b border-[var(--border-hairline)] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-[#EA580C]/15 text-[#FF8A4C] flex items-center justify-center shrink-0">
              <Info className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h2 className="text-[14px] font-semibold text-[var(--text-primary)] truncate">
                Stream Error & Info
              </h2>
              <p className="text-[11px] text-[var(--text-muted)] truncate">
                {snap.activeChannel
                  ? `${snap.activeChannel}${snap.activeServer ? ` · ${snap.activeServer}` : ''}`
                  : `Platform: ${snap.platform}`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close stream info"
            className="w-8 h-8 rounded-full hover:bg-[var(--bg-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)] flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
          {snap.lastError ? (
            <div className="rounded-xl bg-red-500/10 border border-red-500/25 p-3 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-semibold text-red-400">
                  Latest Failure: {snap.lastError.code}
                </span>
                {snap.lastError.httpStatus ? (
                  <span className="text-[11px] font-mono text-red-300">
                    HTTP {snap.lastError.httpStatus}
                  </span>
                ) : null}
              </div>
              <p className="text-[12px] text-[var(--text-primary)] break-words">
                {snap.lastError.detail}
              </p>
              {snap.lastError.proxyError && (
                <p className="text-[11px] text-red-300/90 font-mono break-all">
                  Proxy: {snap.lastError.proxyError}
                </p>
              )}
              {snap.lastError.url && (
                <p className="text-[10.5px] text-[var(--text-muted)] font-mono break-all">
                  {snap.lastError.url}
                </p>
              )}
            </div>
          ) : (
            <div className="rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] p-3 text-[12px] text-[var(--text-secondary)]">
              No fatal stream error recorded yet. If a channel fails or stalls, copy this report to share the exact technical cause.
            </div>
          )}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                Diagnostic Report
              </span>
              <span className="text-[11px] text-[var(--text-muted)]">
                {snap.events.length} {snap.events.length === 1 ? 'event' : 'events'}
              </span>
            </div>
            <pre className="w-full max-h-60 overflow-auto rounded-xl bg-black/45 border border-[var(--border-hairline)] p-3 text-[11px] leading-relaxed font-mono text-[var(--text-secondary)] whitespace-pre-wrap break-all select-text">
              {reportText}
            </pre>
          </div>
        </div>

        <div className="px-4 py-3 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={() => streamDiagnostics.clearAll()}
            className="h-9 px-3 rounded-xl bg-[var(--bg-subtle)] hover:brightness-110 text-[12px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear</span>
          </button>

          <div className="flex items-center gap-2">
            {onSendToPc && (
              <button
                type="button"
                onClick={handleSend}
                className="h-9 px-3.5 rounded-xl bg-[var(--bg-subtle)] hover:brightness-110 border border-[var(--border-hairline)] text-[12px] font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                {sentToPc ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Sent to PC</span>
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5 text-[#FF8A4C]" />
                    <span>Send to PC</span>
                  </>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={handleCopy}
              className="h-9 px-4 rounded-xl bg-[#EA580C] hover:bg-[#F97316] text-white text-[12px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy Error</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
