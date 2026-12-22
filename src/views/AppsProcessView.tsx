import React, { useMemo, useState } from 'react';
import {
  Activity,
  ExternalLink,
  Pin,
  PinOff,
  Plus,
  Search,
  XCircle,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import type { DesktopAppItem } from '../types/rusty';

interface AppsProcessViewProps {
  session: RustySessionApi;
}

export const AppsProcessView: React.FC<AppsProcessViewProps> = ({ session }) => {
  const [subTab, setSubTab] = useState<'launcher' | 'processes'>('launcher');
  const [appQuery, setAppQuery] = useState('');
  const [procQuery, setProcQuery] = useState('');
  const [confirmKillPid, setConfirmKillPid] = useState<number | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [newAppName, setNewAppName] = useState('');
  const [newAppExe, setNewAppExe] = useState('');
  const [newAppCat, setNewAppCat] = useState<DesktopAppItem['category']>('System');

  const apps = session.state?.apps ?? [];
  const processes = session.state?.processes ?? [];

  const pinnedApps = useMemo(() => apps.filter((a) => a.pinned), [apps]);

  const filteredCatalog = useMemo(() => {
    const q = appQuery.trim().toLowerCase();
    if (!q) return apps;
    return apps.filter(
      (a) =>
        a.name.toLowerCase().includes(q) ||
        a.executable.toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q)
    );
  }, [apps, appQuery]);

  const filteredProcesses = useMemo(() => {
    const q = procQuery.trim().toLowerCase();
    if (!q) return processes;
    return processes.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        String(p.pid).includes(q) ||
        p.category.toLowerCase().includes(q)
    );
  }, [processes, procQuery]);

  const handleAddCustom = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAppName.trim() || !newAppExe.trim()) return;
    session.addCustomApp(newAppName.trim(), newAppExe.trim(), newAppCat);
    setNewAppName('');
    setNewAppExe('');
    setShowAddForm(false);
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {/* Minimal Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex items-center p-1 rounded-xl bg-[#121215] border border-white/[0.07]">
          <button
            type="button"
            onClick={() => setSubTab('launcher')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              subTab === 'launcher'
                ? 'bg-gradient-to-r from-[#EA580C] to-[#C2410C] text-white'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            Desktop Launcher ({pinnedApps.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('processes')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              subTab === 'processes'
                ? 'bg-gradient-to-r from-[#EA580C] to-[#C2410C] text-white'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            PC Processes ({processes.length})
          </button>
        </div>

        {subTab === 'launcher' && (
          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            className="h-9 px-3.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] border border-white/[0.08] text-xs font-medium text-zinc-100 flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 text-[#FF7A33]" />
            Add Desktop Shortcut
          </button>
        )}
      </div>

      {subTab === 'launcher' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Pinned Direct Launch Deck (Mirrored to Phone Screen) */}
          <section className="lg:col-span-7 rounded-2xl bg-[#121215] border border-white/[0.07] p-6">
            <div className="flex items-center justify-between mb-5">
              <div>
                <h2 className="text-base font-semibold text-white">Direct Launch Deck</h2>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Tap any tile from your phone to open on PC immediately without viewing the screen
                </p>
              </div>
            </div>

            {showAddForm && (
              <form
                onSubmit={handleAddCustom}
                className="mb-5 p-4 rounded-xl bg-[#09090B] border border-white/[0.08] grid grid-cols-1 sm:grid-cols-3 gap-2.5"
              >
                <input
                  type="text"
                  value={newAppName}
                  onChange={(e) => setNewAppName(e.target.value)}
                  placeholder="App name (e.g. Ableton)"
                  className="h-9 px-3 rounded-lg bg-[#141418] border border-white/[0.08] text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#EA580C]"
                />
                <input
                  type="text"
                  value={newAppExe}
                  onChange={(e) => setNewAppExe(e.target.value)}
                  placeholder="Executable (e.g. Live.exe)"
                  className="h-9 px-3 rounded-lg bg-[#141418] border border-white/[0.08] text-xs font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#EA580C]"
                />
                <div className="flex gap-2">
                  <select
                    value={newAppCat}
                    onChange={(e) => setNewAppCat(e.target.value as DesktopAppItem['category'])}
                    className="h-9 px-2.5 rounded-lg bg-[#141418] border border-white/[0.08] text-xs text-zinc-200 focus:outline-none"
                  >
                    <option value="Creative">Creative</option>
                    <option value="Dev">Dev</option>
                    <option value="Media">Media</option>
                    <option value="Games">Games</option>
                    <option value="Social">Social</option>
                    <option value="System">System</option>
                  </select>
                  <button
                    type="submit"
                    className="flex-1 h-9 rounded-lg bg-[#EA580C] hover:bg-[#F97316] text-xs font-semibold text-white transition-colors"
                  >
                    Pin
                  </button>
                </div>
              </form>
            )}

            {pinnedApps.length === 0 ? (
              <div className="py-12 text-center text-xs text-zinc-500">
                Pin PC software from the search list on the right to build your quick deck.
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {pinnedApps.map((app) => (
                  <div
                    key={app.id}
                    className="group relative rounded-xl bg-[#18181D] hover:bg-white/[0.08] border border-white/[0.07] transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => session.launchApp(app.id)}
                      className="w-full p-4 text-left flex flex-col justify-between min-h-[104px] active:scale-[0.98] transition-transform"
                    >
                      <div className="flex items-center justify-between w-full">
                        <span className="w-9 h-9 rounded-lg bg-gradient-to-br from-[#EA580C]/25 to-[#9A3412]/15 border border-[#EA580C]/30 flex items-center justify-center font-display font-bold text-xs text-[#FF8A3D]">
                          {app.name.slice(0, 2).toUpperCase()}
                        </span>
                        <ExternalLink className="w-3.5 h-3.5 text-zinc-500 group-hover:text-[#FF8A3D] transition-colors" />
                      </div>
                      <div className="mt-3">
                        <p className="text-sm font-semibold text-zinc-100 truncate">{app.name}</p>
                        <p className="text-[11px] text-zinc-500 font-mono truncate mt-0.5">
                          {app.executable}
                        </p>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => session.togglePinApp(app.id)}
                      title="Unpin from deck"
                      aria-label={`Unpin ${app.name}`}
                      className="absolute top-2.5 right-9 opacity-0 group-hover:opacity-100 focus:opacity-100 w-6 h-6 rounded-md flex items-center justify-center text-zinc-500 hover:text-zinc-200 transition-opacity"
                    >
                      <PinOff className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Right: Search Installed PC Software (Logiciels) */}
          <section className="lg:col-span-5 rounded-2xl bg-[#121215] border border-white/[0.07] p-6">
            <h3 className="text-sm font-semibold text-white mb-3">Search PC Software</h3>
            <div className="relative mb-4">
              <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={appQuery}
                onChange={(e) => setAppQuery(e.target.value)}
                placeholder="Search installed logiciels, .exe, category..."
                className="w-full h-10 pl-10 pr-4 rounded-xl bg-[#09090B] border border-white/[0.07] text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-[#EA580C]/60"
              />
            </div>

            <div className="divide-y divide-white/[0.05] max-h-[420px] overflow-y-auto pr-1">
              {filteredCatalog.map((app) => (
                <div
                  key={app.id}
                  className="py-2.5 flex items-center justify-between gap-3"
                >
                  <button
                    type="button"
                    onClick={() => session.launchApp(app.id)}
                    className="flex-1 min-w-0 text-left hover:text-white transition-colors"
                  >
                    <p className="text-xs font-medium text-zinc-100 truncate">{app.name}</p>
                    <p className="text-[11px] text-zinc-500 truncate">
                      {app.category} · <span className="font-mono">{app.executable}</span>
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => session.togglePinApp(app.id)}
                    className={`h-8 px-2.5 rounded-lg text-xs font-medium flex items-center gap-1.5 shrink-0 transition-colors ${
                      app.pinned
                        ? 'bg-[#EA580C]/15 text-[#FF8A3D] border border-[#EA580C]/35'
                        : 'bg-white/[0.04] hover:bg-white/[0.08] text-zinc-300 border border-white/[0.07]'
                    }`}
                  >
                    <Pin className="w-3 h-3" />
                    {app.pinned ? 'Pinned' : 'Pin'}
                  </button>
                </div>
              ))}
            </div>
          </section>
        </div>
      ) : (
        /* PC Process Manager Table */
        <section className="rounded-2xl bg-[#121215] border border-white/[0.07] overflow-hidden">
          <div className="p-5 border-b border-white/[0.07] flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-white">Running Windows Processes</h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                Inspect live memory &amp; CPU load and terminate unresponsive tasks remotely
              </p>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={procQuery}
                onChange={(e) => setProcQuery(e.target.value)}
                placeholder="Filter process or PID..."
                className="w-full h-9 pl-9 pr-3 rounded-xl bg-[#09090B] border border-white/[0.07] text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-[#EA580C]/60"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/[0.06] text-[11px] font-medium text-zinc-500">
                  <th className="py-3 px-5">Process</th>
                  <th className="py-3 px-4">PID</th>
                  <th className="py-3 px-4 text-right">CPU</th>
                  <th className="py-3 px-4 text-right">Memory</th>
                  <th className="py-3 px-5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05] text-xs">
                {filteredProcesses.map((proc) => (
                  <tr
                    key={proc.pid}
                    className="hover:bg-white/[0.025] transition-colors"
                  >
                    <td className="py-3 px-5">
                      <p className="font-mono font-medium text-zinc-100">{proc.name}</p>
                      <p className="text-[11px] text-zinc-500">{proc.category}</p>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-zinc-400">
                      {proc.pid}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono tabular-nums ${
                        proc.cpuPercent > 15 ? 'text-[#FF8A3D] font-semibold' : 'text-zinc-300'
                      }`}
                    >
                      {proc.cpuPercent.toFixed(1)}%
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-zinc-300">
                      {proc.memoryMb.toLocaleString()} MB
                    </td>
                    <td className="py-3 px-5 text-right">
                      {confirmKillPid === proc.pid ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              session.killProcess(proc.pid);
                              setConfirmKillPid(null);
                            }}
                            className="h-7 px-2.5 rounded-lg bg-[#DC2626] hover:bg-[#EF4444] text-[11px] font-semibold text-white transition-colors"
                          >
                            Confirm End
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmKillPid(null)}
                            className="h-7 px-2 rounded-lg bg-white/[0.06] text-[11px] text-zinc-300"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmKillPid(proc.pid)}
                          className="h-7 px-2.5 rounded-lg bg-white/[0.04] hover:bg-[#DC2626]/20 hover:text-red-300 border border-white/[0.07] text-[11px] font-medium text-zinc-300 inline-flex items-center gap-1.5 transition-colors"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          End
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {filteredProcesses.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-zinc-500">
                      No running processes match your filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};
