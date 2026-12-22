import React, { useMemo, useState } from 'react';
import { Search, XCircle } from 'lucide-react';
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
      (p) => p.name.toLowerCase().includes(q) || String(p.pid).includes(q)
    );
  }, [processes, query]);

  return (
    <div className="max-w-4xl mx-auto space-y-4">
      <div className="relative">
        <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter running processes..."
          className="w-full h-11 pl-10 pr-4 rounded-2xl glass-panel text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:ring-1 focus:ring-[#FF7A33]/60"
        />
      </div>

      <div className="rounded-3xl glass-panel divide-y divide-white/[0.05] overflow-hidden">
        {filtered.map((proc) => (
          <div
            key={proc.pid}
            className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-white/[0.025] transition-colors"
          >
            <div className="min-w-0">
              <p className="text-sm font-mono font-medium text-zinc-100 truncate">{proc.name}</p>
              <p className="text-[11px] font-mono tabular-nums text-zinc-500 mt-0.5">
                PID {proc.pid} ·{' '}
                <span className={proc.cpuPercent > 15 ? 'text-[#FF8A3D]' : ''}>
                  {proc.cpuPercent.toFixed(1)}% CPU
                </span>{' '}
                · {proc.memoryMb.toLocaleString()} MB
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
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
                    Confirm
                  </RustButton>
                  <RustButton variant="ghost" size="sm" onClick={() => setConfirmPid(null)}>
                    Cancel
                  </RustButton>
                </>
              ) : (
                <RustButton
                  variant="glass"
                  size="sm"
                  onClick={() => setConfirmPid(proc.pid)}
                >
                  <XCircle className="w-3.5 h-3.5 text-zinc-400" />
                  End
                </RustButton>
              )}
            </div>
          </div>
        ))}

        {filtered.length === 0 && (
          <div className="py-12 text-center text-xs text-zinc-500">No processes found</div>
        )}
      </div>
    </div>
  );
};
