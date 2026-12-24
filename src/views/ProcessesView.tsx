import React, { useMemo, useState } from 'react';
import { Monitor, Search, XCircle } from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import { RustButton } from '../components/RustButton';

interface ProcessesViewProps {
  session: RustySessionApi;
}

export const ProcessesView: React.FC<ProcessesViewProps> = ({ session }) => {
  const [query, setQuery] = useState('');
  const [confirmPid, setConfirmPid] = useState<number | null>(null);

  const processes = session.state?.processes ?? [];
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return processes;
    return processes.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.windowTitle || '').toLowerCase().includes(q) ||
        String(p.pid).includes(q)
    );
  }, [processes, query]);

  if (!session.bridgeConnected && processes.length === 0) {
    return (
      <div className="max-w-lg mx-auto pt-8 px-2">
        <div className="rounded-[20px] surface-card p-6 text-center space-y-3">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-[var(--bg-subtle)] flex items-center justify-center text-[var(--text-secondary)]">
            <Monitor className="w-5 h-5" />
          </div>
          <p className="text-sm font-semibold">PC Host Not Active</p>
          <p className="text-xs text-[var(--text-muted)] leading-relaxed max-w-xs mx-auto">
            Start the local PC Host Bridge from Desktop Settings to inspect and close real running Windows taskbar apps from your phone.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto space-y-3.5">
      <div className="relative">
        <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search open PC apps..."
          className="w-full h-11 pl-10 pr-4 rounded-xl surface-card text-sm placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-white/20"
        />
      </div>

      <div className="rounded-[18px] surface-card divide-y divide-[var(--border-hairline)] overflow-hidden">
        {filtered.map((proc) => {
          const title = proc.windowTitle?.trim() || proc.name.replace(/\.exe$/i, '');
          return (
            <div
              key={proc.pid}
              className="px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-[var(--bg-subtle)]/50 transition-colors"
            >
              <div className="min-w-0">
                <p className="text-[14px] font-medium truncate">{title}</p>
                <p className="text-[11px] tabular-nums text-[var(--text-muted)] mt-0.5 truncate">
                  {proc.name} · {proc.memoryMb.toLocaleString()} MB · PID {proc.pid}
                </p>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {confirmPid === proc.pid ? (
                  <>
                    <RustButton
                      variant="danger"
                      size="sm"
                      onClick={() => {
                        session.killProcess(proc.pid);
                        setConfirmPid(null);
                      }}
                    >
                      Close
                    </RustButton>
                    <RustButton variant="ghost" size="sm" onClick={() => setConfirmPid(null)}>
                      Cancel
                    </RustButton>
                  </>
                ) : (
                  <button
                    type="button"
                    data-snow-frost="btn"
                    onClick={() => setConfirmPid(proc.pid)}
                    className="h-8 px-3 rounded-xl bg-[var(--bg-subtle)] hover:bg-red-500/15 hover:text-red-400 text-xs font-medium text-[var(--text-secondary)] flex items-center gap-1.5 transition-colors"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    End
                  </button>
                )}
              </div>
            </div>
          );
        })}

        {filtered.length === 0 && (
          <div className="py-10 text-center text-xs text-[var(--text-muted)]">
            No open desktop windows found
          </div>
        )}
      </div>
    </div>
  );
};
