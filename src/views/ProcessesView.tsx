import React, { useEffect, useMemo, useState } from 'react';
import {
  AppWindow,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cpu,
  HardDrive,
  Hash,
  MemoryStick,
  Monitor,
  Network,
  Power,
  Search,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import type { PcProcess } from '../types/rusty';
import { ActionSheet } from '../components/ActionSheet';
import { ThemedIcon } from '../components/FluentIllustrations';

const PERF_ACCORDION_KEY = 'ad_rusty_proc_perf_open_v1';

function readPerfOpenPref(): boolean {
  try {
    const raw = localStorage.getItem(PERF_ACCORDION_KEY);
    return raw === null ? true : raw === '1';
  } catch {
    return true;
  }
}

interface ProcessesViewProps {
  session: RustySessionApi;
}

interface MetricSample {
  cpuPercent: number;
  gpuPercent: number;
  ramPercent: number;
  ramUsedGb?: number;
  ramTotalGb?: number;
  netKbps: number;
  sshConnections: number;
  ts?: number;
}

interface MetricsApiResponse extends MetricSample {
  history?: MetricSample[];
}

const LiveMetricChart: React.FC<{
  values: number[];
  maxVal?: number;
  stroke: string;
  fillId: string;
}> = ({ values, maxVal = 100, stroke, fillId }) => {
  const w = 160;
  const h = 54;
  const { linePath, areaPath, lastPt } = useMemo(() => {
    const raw = values.length > 0 ? values : [0];
    // Pad smoothly to at least 16 points so the chart fills the card width cleanly right away
    const list =
      raw.length >= 2
        ? raw
        : [raw[0] ?? 0, raw[0] ?? 0];
    const ceil = Math.max(1, maxVal);
    const pts = list.map((v, idx) => {
      const x = (idx / Math.max(1, list.length - 1)) * w;
      const clamped = Math.min(ceil, Math.max(0, v));
      const y = h - 4 - (clamped / ceil) * (h - 10);
      return [x, y] as const;
    });
    const d = pts
      .map(([x, y], i) => {
        if (i === 0) return `M${x.toFixed(1)},${y.toFixed(1)}`;
        const [px, py] = pts[i - 1];
        const cx = ((px + x) / 2).toFixed(1);
        return `C${cx},${py.toFixed(1)} ${cx},${y.toFixed(1)} ${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
    return {
      linePath: d,
      areaPath: `${d} L${w},${h} L0,${h} Z`,
      lastPt: pts[pts.length - 1] ?? ([w, h - 4] as const),
    };
  }, [values, maxVal]);

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-[54px] overflow-visible">
      <defs>
        <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity="0.28" />
          <stop offset="100%" stopColor={stroke} stopOpacity="0.01" />
        </linearGradient>
      </defs>
      {/* Subtle Task-Manager reference gridlines */}
      <line x1="0" y1={h * 0.28} x2={w} y2={h * 0.28} stroke="currentColor" strokeOpacity="0.07" strokeWidth="1" />
      <line x1="0" y1={h * 0.56} x2={w} y2={h * 0.56} stroke="currentColor" strokeOpacity="0.07" strokeWidth="1" />
      <line x1="0" y1={h * 0.84} x2={w} y2={h * 0.84} stroke="currentColor" strokeOpacity="0.07" strokeWidth="1" />
      <path d={areaPath} fill={`url(#${fillId})`} />
      <path
        d={linePath}
        fill="none"
        stroke={stroke}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx={lastPt[0]} cy={lastPt[1]} r="2.4" fill={stroke} />
    </svg>
  );
};

export const ProcessesView: React.FC<ProcessesViewProps> = ({ session }) => {
  const [query, setQuery] = useState('');
  const [selectedProc, setSelectedProc] = useState<PcProcess | null>(null);
  const [perfOpen, setPerfOpen] = useState<boolean>(() => readPerfOpenPref());
  const [history, setHistory] = useState<MetricSample[]>([]);

  const apiBase = session.serverOrigin || '';

  const togglePerfOpen = () => {
    setPerfOpen((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(PERF_ACCORDION_KEY, next ? '1' : '0');
      } catch {
        // Ignore
      }
      return next;
    });
  };

  useEffect(() => {
    let cancelled = false;
    let seeded = false;

    const poll = async () => {
      try {
        const res = await fetch(`${apiBase}/api/system/metrics`, { cache: 'no-store' });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as MetricsApiResponse;
        if (cancelled) return;
        const sample: MetricSample = {
          cpuPercent: Number(data.cpuPercent) || 0,
          gpuPercent: Number(data.gpuPercent) || 0,
          ramPercent: Number(data.ramPercent) || 0,
          ramUsedGb: typeof data.ramUsedGb === 'number' ? data.ramUsedGb : undefined,
          ramTotalGb: typeof data.ramTotalGb === 'number' ? data.ramTotalGb : undefined,
          netKbps: Number(data.netKbps) || 0,
          sshConnections: Number(data.sshConnections) || 0,
          ts: data.ts ?? Date.now(),
        };
        if (!seeded && Array.isArray(data.history) && data.history.length > 0) {
          seeded = true;
          const cleanHist = data.history.slice(-60).map((item) => ({
            cpuPercent: Number(item.cpuPercent) || 0,
            gpuPercent: Number(item.gpuPercent) || 0,
            ramPercent: Number(item.ramPercent) || 0,
            ramUsedGb: typeof item.ramUsedGb === 'number' ? item.ramUsedGb : undefined,
            ramTotalGb: typeof item.ramTotalGb === 'number' ? item.ramTotalGb : undefined,
            netKbps: Number(item.netKbps) || 0,
            sshConnections: Number(item.sshConnections) || 0,
            ts: item.ts,
          }));
          setHistory([...cleanHist.slice(-59), sample]);
        } else {
          seeded = true;
          setHistory((prev) => [...prev.slice(-59), sample]);
        }
      } catch {
        // Ignore transient offline/timeout
      }
    };

    void poll();
    const intervalMs = perfOpen ? 1000 : 3500;
    const timer = window.setInterval(() => void poll(), intervalMs);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [apiBase, perfOpen]);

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
            Connect to your Windows PC to inspect live system telemetry and manage running apps.
          </p>
        </div>
      </div>
    );
  }

  const selectedTitle =
    selectedProc?.windowTitle?.trim() || selectedProc?.name.replace(/\.exe$/i, '') || '';

  return (
    <div className="max-w-5xl mx-auto space-y-3.5 pb-6">
      <div className="sticky top-0 z-20 -mx-1 px-1 py-1.5 bg-[var(--bg-canvas)]/88 backdrop-blur-xl rounded-b-2xl">
        <div className="relative">
          <span className="absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none flex items-center justify-center">
            <ThemedIcon kind="search" size={20} sub fallback={<Search className="w-4 h-4 text-[var(--text-muted)]" />} />
          </span>
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search open PC apps..."
            className="w-full h-11 pl-11 pr-4 rounded-xl bg-[var(--bg-input)] border-0 text-sm placeholder:text-[var(--text-muted)] outline-none shadow-none"
          />
        </div>
      </div>

      {/* Collapsible Live PC Performance Accordion (remembers open/closed state) */}
      <div className="rounded-[20px] surface-card overflow-hidden">
        <button
          type="button"
          onClick={togglePerfOpen}
          aria-expanded={perfOpen}
          className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--bg-subtle)]/40 transition-colors cursor-pointer"
        >
          <div className="min-w-0">
            <p className="text-[13.5px] font-semibold text-[var(--text-primary)] leading-tight">
              Live PC Performance
            </p>
            <p className="text-[10.5px] font-mono text-[var(--text-muted)] tabular-nums mt-0.5 truncate">
              {latest.ramTotalGb
                ? `RAM ${latest.ramUsedGb?.toFixed(1)} / ${latest.ramTotalGb.toFixed(0)} GB`
                : `RAM ${latest.ramPercent.toFixed(0)}%`}
            </p>
          </div>
          <ChevronDown
            className={`w-4 h-4 text-[var(--text-muted)] shrink-0 transition-transform duration-200 ${
              perfOpen ? 'rotate-180' : ''
            }`}
          />
        </button>

        {perfOpen && (
          <div className="px-4 pb-4 pt-0.5 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-xl bg-[var(--bg-subtle)] p-3 space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="flex items-center gap-1.5 text-[var(--text-muted)]">
                  <ThemedIcon kind="cpu" size={17} fallback={<Cpu className="w-3.5 h-3.5 text-[var(--accent-core)]" />} />
                  CPU
                </span>
                <span className="font-mono font-semibold text-[var(--text-primary)] tabular-nums">
                  {latest.cpuPercent.toFixed(0)}%
                </span>
              </div>
              <LiveMetricChart
                values={history.map((h) => h.cpuPercent)}
                stroke="var(--accent-core)"
                fillId="proc-cpu-grad"
              />
            </div>

            <div className="rounded-xl bg-[var(--bg-subtle)] p-3 space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="flex items-center gap-1.5 text-[var(--text-muted)]">
                  <ThemedIcon kind="ramCard" size={17} sub fallback={<HardDrive className="w-3.5 h-3.5 text-[#A855F7]" />} />
                  RAM
                </span>
                <span className="font-mono font-semibold text-[var(--text-primary)] tabular-nums">
                  {latest.ramPercent.toFixed(0)}%
                </span>
              </div>
              <LiveMetricChart
                values={history.map((h) => h.ramPercent)}
                stroke="#A855F7"
                fillId="proc-ram-grad"
              />
            </div>

            <div className="rounded-xl bg-[var(--bg-subtle)] p-3 space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="flex items-center gap-1.5 text-[var(--text-muted)]">
                  <ThemedIcon kind="monitor" size={17} sub fallback={<Monitor className="w-3.5 h-3.5 text-[#38BDF8]" />} />
                  GPU
                </span>
                <span className="font-mono font-semibold text-[var(--text-primary)] tabular-nums">
                  {latest.gpuPercent.toFixed(0)}%
                </span>
              </div>
              <LiveMetricChart
                values={history.map((h) => h.gpuPercent)}
                stroke="#38BDF8"
                fillId="proc-gpu-grad"
              />
            </div>

            <div className="rounded-xl bg-[var(--bg-subtle)] p-3 space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="flex items-center gap-1.5 text-[var(--text-muted)]">
                  <ThemedIcon kind="wifi" size={17} sub fallback={<Network className="w-3.5 h-3.5 text-[#10B981]" />} />
                  Network
                </span>
                <span className="font-mono font-semibold text-[var(--text-primary)] tabular-nums">
                  {latest.netKbps >= 1024
                    ? `${(latest.netKbps / 1024).toFixed(1)}M`
                    : `${Math.round(latest.netKbps)}K`}
                </span>
              </div>
              <LiveMetricChart
                values={history.map((h) => h.netKbps)}
                maxVal={maxNet}
                stroke="#10B981"
                fillId="proc-net-grad"
              />
            </div>
          </div>
        )}
      </div>

      <div className="rounded-[18px] surface-card divide-y divide-[var(--border-hairline)] overflow-hidden">
        {filtered.map((proc) => {
          const title = proc.windowTitle?.trim() || proc.name.replace(/\.exe$/i, '');
          return (
            <button
              key={proc.pid}
              type="button"
              onClick={() => setSelectedProc(proc)}
              className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--bg-subtle)]/55 active:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
            >
              <div className="min-w-0">
                <p className="text-[14px] font-medium text-[var(--text-primary)] truncate">
                  {title}
                </p>
                <p className="text-[11px] tabular-nums text-[var(--text-muted)] mt-0.5 truncate">
                  {proc.name} · {proc.memoryMb.toLocaleString()} MB · PID {proc.pid}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0 text-[var(--text-muted)]">
                <span className="text-[11px] font-mono tabular-nums hidden sm:inline">
                  {proc.memoryMb.toLocaleString()} MB
                </span>
                <ChevronRight className="w-4 h-4 opacity-60" />
              </div>
            </button>
          );
        })}

        {filtered.length === 0 && (
          <div className="py-10 text-center text-xs text-[var(--text-muted)]">
            No open desktop windows found
          </div>
        )}
      </div>

      {/* Process Details & Refined Confirmation Bottom Sheet */}
      <ActionSheet open={Boolean(selectedProc)} onClose={() => setSelectedProc(null)}>
        {selectedProc && (
          <div className="space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-2xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] flex items-center justify-center shrink-0 text-[var(--text-primary)]">
                <AppWindow className="w-5 h-5" strokeWidth={1.8} />
              </div>
              <div className="min-w-0 flex-1 pt-0.5">
                <h3 className="font-display text-[15px] font-semibold text-[var(--text-primary)] leading-snug break-words">
                  {selectedTitle}
                </h3>
                <p className="text-[11.5px] font-mono text-[var(--text-muted)] mt-0.5 truncate">
                  {selectedProc.name}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-xl bg-[var(--bg-subtle)] px-3 py-2.5 space-y-1">
                <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                  <Hash className="w-3 h-3 shrink-0" />
                  <span>PID</span>
                </div>
                <p className="text-xs font-mono font-semibold text-[var(--text-primary)] tabular-nums">
                  {selectedProc.pid}
                </p>
              </div>
              <div className="rounded-xl bg-[var(--bg-subtle)] px-3 py-2.5 space-y-1">
                <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                  <MemoryStick className="w-3 h-3 shrink-0" />
                  <span>Memory</span>
                </div>
                <p className="text-xs font-mono font-semibold text-[var(--text-primary)] tabular-nums">
                  {selectedProc.memoryMb.toLocaleString()} MB
                </p>
              </div>
              <div className="rounded-xl bg-[var(--bg-subtle)] px-3 py-2.5 space-y-1">
                <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                  <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                  <span>Status</span>
                </div>
                <p className="text-xs font-medium text-[var(--text-primary)] truncate">
                  {selectedProc.status || 'Running'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setSelectedProc(null)}
                className="flex-1 h-11 rounded-xl bg-[var(--bg-subtle)] hover:brightness-110 text-xs font-semibold text-[var(--text-primary)]/85 transition-all cursor-pointer"
              >
                Keep Open
              </button>
              <button
                type="button"
                onClick={() => {
                  session.killProcess(selectedProc.pid);
                  setSelectedProc(null);
                }}
                className="flex-1 h-11 rounded-xl bg-[var(--bg-subtle)] hover:brightness-110 text-xs font-semibold text-red-400 hover:text-red-300 flex items-center justify-center gap-1.5 transition-all cursor-pointer"
              >
                <Power className="w-3.5 h-3.5" />
                <span>End Process</span>
              </button>
            </div>
          </div>
        )}
      </ActionSheet>
    </div>
  );
};
