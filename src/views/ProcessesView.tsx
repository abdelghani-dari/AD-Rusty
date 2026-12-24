import React, { useEffect, useMemo, useState } from 'react';
import { Activity, Cpu, HardDrive, Monitor, Network, Search, XCircle } from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import { RustButton } from '../components/RustButton';

interface ProcessesViewProps {
  session: RustySessionApi;
}

interface MetricSample {
  cpuPercent: number;
  gpuPercent: number;
  ramPercent: number;
  netKbps: number;
  sshConnections: number;
}

const MiniSparkline: React.FC<{
  values: number[];
  maxVal?: number;
  stroke: string;
  fillId: string;
}> = ({ values, maxVal = 100, stroke, fillId }) => {
  const w = 140;
  const h = 42;
  const pts = useMemo(() => {
    const list = values.length > 1 ? values : [0, values[0] ?? 0];
    const ceil = Math.max(1, maxVal);
    return list.map((v, idx) => {
      const x = (idx / Math.max(1, list.length - 1)) * w;
      const y = h - 3 - (Math.min(ceil, Math.max(0, v)) / ceil) * (h - 6);
      return [x, y] as const;
    });
  }, [values, maxVal]);

  const linePath = pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L${w},${h} L0,${h} Z`;

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-[42px] overflow-visible">
      <defs>
        <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity="0.32" />
          <stop offset="100%" stopColor={stroke} stopOpacity="0.0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#${fillId})`} />
      <path
        d={linePath}
        fill="none"
        stroke={stroke}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};

export const ProcessesView: React.FC<ProcessesViewProps> = ({ session }) => {
  const [query, setQuery] = useState('');
  const [confirmPid, setConfirmPid] = useState<number | null>(null);
  const [monitorOpen, setMonitorOpen] = useState(false);
  const [history, setHistory] = useState<MetricSample[]>([]);

  const apiBase = session.serverOrigin || '';

  useEffect(() => {
    if (!monitorOpen) return;
    let cancelled = false;

    const poll = async () => {
      try {
        const res = await fetch(`${apiBase}/api/system/metrics`, { cache: 'no-store' });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as MetricSample;
        if (cancelled) return;
        setHistory((prev) => [...prev.slice(-49), data]);
      } catch {
        // Ignore transient offline/timeout
      }
    };

    void poll();
    const timer = window.setInterval(() => void poll(), 1200);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [apiBase, monitorOpen]);

  const latest = history[history.length - 1] ?? {
    cpuPercent: 0,
    gpuPercent: 0,
    ramPercent: 0,
    netKbps: 0,
    sshConnections: 0,
  };
  const maxNet = Math.max(128, ...history.map((h) => h.netKbps));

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
      <div className="flex items-center gap-2.5">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search open PC apps..."
            className="w-full h-11 pl-10 pr-4 rounded-xl surface-card text-sm placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-white/20"
          />
        </div>

        <button
          type="button"
          data-snow-frost="btn"
          onClick={() => setMonitorOpen((v) => !v)}
          className={`h-11 px-3.5 rounded-xl text-xs font-semibold flex items-center gap-2 shrink-0 transition-all ${
            monitorOpen
              ? 'bg-[#EA580C] text-white shadow-sm'
              : 'surface-card text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          <Activity className="w-4 h-4" />
          <span className="hidden sm:inline">Monitor Performance</span>
          <span className="sm:hidden">Monitor</span>
        </button>
      </div>

      {monitorOpen && (
        <div className="rounded-[20px] surface-card p-4 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-[var(--text-primary)]">
              Realtime Performance · Last 1 Min
            </span>
            <span className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums">
              SSH: {latest.sshConnections} active
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-xl bg-[var(--bg-subtle)] p-2.5 space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="flex items-center gap-1 text-[var(--text-muted)]">
                  <Cpu className="w-3.5 h-3.5 text-[#EA580C]" />
                  CPU
                </span>
                <span className="font-mono font-semibold tabular-nums">{latest.cpuPercent}%</span>
              </div>
              <MiniSparkline
                values={history.map((h) => h.cpuPercent)}
                stroke="#EA580C"
                fillId="proc-cpu-grad"
              />
            </div>

            <div className="rounded-xl bg-[var(--bg-subtle)] p-2.5 space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="flex items-center gap-1 text-[var(--text-muted)]">
                  <Monitor className="w-3.5 h-3.5 text-[#38BDF8]" />
                  GPU
                </span>
                <span className="font-mono font-semibold tabular-nums">{latest.gpuPercent}%</span>
              </div>
              <MiniSparkline
                values={history.map((h) => h.gpuPercent)}
                stroke="#38BDF8"
                fillId="proc-gpu-grad"
              />
            </div>

            <div className="rounded-xl bg-[var(--bg-subtle)] p-2.5 space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="flex items-center gap-1 text-[var(--text-muted)]">
                  <HardDrive className="w-3.5 h-3.5 text-[#A855F7]" />
                  RAM
                </span>
                <span className="font-mono font-semibold tabular-nums">{latest.ramPercent}%</span>
              </div>
              <MiniSparkline
                values={history.map((h) => h.ramPercent)}
                stroke="#A855F7"
                fillId="proc-ram-grad"
              />
            </div>

            <div className="rounded-xl bg-[var(--bg-subtle)] p-2.5 space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="flex items-center gap-1 text-[var(--text-muted)]">
                  <Network className="w-3.5 h-3.5 text-[#10B981]" />
                  Net/SSH
                </span>
                <span className="font-mono font-semibold tabular-nums">
                  {latest.netKbps >= 1024
                    ? `${(latest.netKbps / 1024).toFixed(1)}M`
                    : `${Math.round(latest.netKbps)}K`}
                </span>
              </div>
              <MiniSparkline
                values={history.map((h) => h.netKbps)}
                maxVal={maxNet}
                stroke="#10B981"
                fillId="proc-net-grad"
              />
            </div>
          </div>
        </div>
      )}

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
