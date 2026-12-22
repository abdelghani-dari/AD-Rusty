import React, { useMemo, useState } from 'react';
import { ExternalLink, Pin, PinOff, Plus, Search } from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import type { DesktopAppItem } from '../types/rusty';
import { RustButton } from '../components/RustButton';

interface AppsLauncherViewProps {
  session: RustySessionApi;
}

export const AppsLauncherView: React.FC<AppsLauncherViewProps> = ({ session }) => {
  const [query, setQuery] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [newName, setNewName] = useState('');
  const [newExe, setNewExe] = useState('');

  const apps = session.state?.apps ?? [];
  const pinned = useMemo(() => apps.filter((a) => a.pinned), [apps]);

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return apps.filter(
      (a) =>
        a.name.toLowerCase().includes(q) ||
        a.executable.toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q)
    );
  }, [apps, query]);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !newExe.trim()) return;
    session.addCustomApp(newName.trim(), newExe.trim(), 'System' as DesktopAppItem['category']);
    setNewName('');
    setNewExe('');
    setShowAdd(false);
  };

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      {/* Unified Search + Add Shortcut Bar */}
      <div className="flex items-center gap-2.5">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search PC apps & logiciels..."
            className="w-full h-11 pl-10 pr-4 rounded-2xl glass-panel text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:ring-1 focus:ring-[#FF7A33]/60"
          />
        </div>
        <RustButton variant="glass" size="md" onClick={() => setShowAdd((v) => !v)}>
          <Plus className="w-4 h-4 text-[#FF8A3D]" />
          <span className="hidden sm:inline">Add</span>
        </RustButton>
      </div>

      {showAdd && (
        <form
          onSubmit={handleAdd}
          className="rounded-2xl glass-panel p-4 grid grid-cols-1 sm:grid-cols-3 gap-2.5"
        >
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="App name"
            className="h-10 px-3.5 rounded-xl bg-white/[0.05] text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:ring-1 focus:ring-[#FF7A33]"
          />
          <input
            type="text"
            value={newExe}
            onChange={(e) => setNewExe(e.target.value)}
            placeholder="Executable (e.g. Live.exe)"
            className="h-10 px-3.5 rounded-xl bg-white/[0.05] text-xs font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:ring-1 focus:ring-[#FF7A33]"
          />
          <RustButton type="submit" variant="primary" size="md" fullWidth>
            Pin to Deck
          </RustButton>
        </form>
      )}

      {/* Live Search Results when typing */}
      {query.trim().length > 0 ? (
        <div className="rounded-3xl glass-panel divide-y divide-white/[0.05] overflow-hidden">
          {searchResults.map((app) => (
            <div
              key={app.id}
              className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-white/[0.03] transition-colors"
            >
              <button
                type="button"
                onClick={() => session.launchApp(app.id)}
                className="flex-1 min-w-0 text-left flex items-center gap-3"
              >
                <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#EA580C]/25 to-[#9A3412]/15 flex items-center justify-center text-xs font-bold text-[#FF8A3D] shrink-0">
                  {app.name.slice(0, 2).toUpperCase()}
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-white truncate">{app.name}</p>
                  <p className="text-[11px] font-mono text-zinc-500 truncate">{app.executable}</p>
                </div>
              </button>

              <div className="flex items-center gap-2 shrink-0">
                <RustButton variant="glass" size="sm" onClick={() => session.launchApp(app.id)}>
                  Open
                </RustButton>
                <button
                  type="button"
                  onClick={() => session.togglePinApp(app.id)}
                  aria-label={app.pinned ? `Unpin ${app.name}` : `Pin ${app.name}`}
                  className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors ${
                    app.pinned ? 'bg-[#EA580C]/20 text-[#FF8A3D]' : 'bg-white/[0.05] text-zinc-400 hover:text-white'
                  }`}
                >
                  {app.pinned ? <PinOff className="w-4 h-4" /> : <Pin className="w-4 h-4" />}
                </button>
              </div>
            </div>
          ))}
          {searchResults.length === 0 && (
            <div className="py-10 text-center text-xs text-zinc-500">No matching PC apps</div>
          )}
        </div>
      ) : (
        /* Direct Launch Grid */
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5">
          {pinned.map((app) => (
            <div key={app.id} className="group relative">
              <button
                type="button"
                onClick={() => session.launchApp(app.id)}
                className="rust-corner-btn w-full h-28 rounded-2xl p-4 text-left flex flex-col justify-between active:scale-[0.97] transition-all overflow-hidden"
              >
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-0 left-0 w-3 h-3 rounded-tl-2xl border-t-[1.5px] border-l-[1.5px] border-[#FF7A33]/60 group-hover:border-[#FF8A3D]"
                />
                <div className="flex items-center justify-between w-full">
                  <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#FF7A33]/25 via-[#EA580C]/15 to-transparent flex items-center justify-center font-display font-bold text-xs text-[#FF8A3D]">
                    {app.name.slice(0, 2).toUpperCase()}
                  </span>
                  <ExternalLink className="w-3.5 h-3.5 text-zinc-600 group-hover:text-[#FF8A3D] transition-colors" />
                </div>
                <p className="text-sm font-semibold text-zinc-100 truncate w-full">{app.name}</p>
              </button>
              <button
                type="button"
                onClick={() => session.togglePinApp(app.id)}
                aria-label={`Unpin ${app.name}`}
                className="absolute top-2.5 right-9 opacity-0 group-hover:opacity-100 focus:opacity-100 w-7 h-7 rounded-lg bg-black/45 flex items-center justify-center text-zinc-400 hover:text-white transition-opacity"
              >
                <PinOff className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
