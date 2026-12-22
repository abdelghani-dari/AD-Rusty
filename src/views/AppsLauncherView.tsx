import React, { useMemo, useState } from 'react';
import { Pin, PinOff, Plus, Search } from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import type { DesktopAppItem } from '../types/rusty';
import { DesktopAppIcon } from '../components/DesktopAppIcon';
import { RustButton } from '../components/RustButton';
import { ActionSheet } from '../components/ActionSheet';

interface AppsLauncherViewProps {
  session: RustySessionApi;
  sheetOpen?: boolean;
  onCloseSheet?: () => void;
}

export const AppsLauncherView: React.FC<AppsLauncherViewProps> = ({
  session,
  sheetOpen = false,
  onCloseSheet,
}) => {
  const [query, setQuery] = useState('');
  const [addOpen, setAddOpen] = useState(false);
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
    setAddOpen(false);
    onCloseSheet?.();
  };

  const isSheetOpen = sheetOpen || addOpen;
  const closeSheet = () => {
    setAddOpen(false);
    onCloseSheet?.();
  };

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      {/* Search + Minimal Add Button */}
      <div className="flex items-center gap-2.5">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search PC apps & logiciels..."
            className="w-full h-11 pl-10 pr-4 rounded-xl surface-card text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:ring-1 focus:ring-white/20"
          />
        </div>
        <RustButton variant="secondary" size="md" onClick={() => setAddOpen(true)} className="h-11">
          <Plus className="w-4 h-4" />
          <span className="hidden sm:inline">Add App</span>
        </RustButton>
      </div>

      {query.trim().length > 0 ? (
        <div className="rounded-2xl surface-card divide-y divide-white/[0.05] overflow-hidden">
          {searchResults.map((app) => (
            <div
              key={app.id}
              className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-white/[0.025] transition-colors"
            >
              <button
                type="button"
                onClick={() => session.launchApp(app.id)}
                className="flex-1 min-w-0 text-left flex items-center gap-3.5"
              >
                <DesktopAppIcon executable={app.executable} size={26} />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-white truncate">{app.name}</p>
                  <p className="text-[11px] font-mono text-zinc-500 truncate">{app.executable}</p>
                </div>
              </button>

              <div className="flex items-center gap-2 shrink-0">
                <RustButton variant="secondary" size="sm" onClick={() => session.launchApp(app.id)}>
                  Open
                </RustButton>
                <button
                  type="button"
                  onClick={() => session.togglePinApp(app.id)}
                  aria-label={app.pinned ? `Unpin ${app.name}` : `Pin ${app.name}`}
                  className={`w-9 h-9 rounded-lg flex items-center justify-center transition-colors ${
                    app.pinned ? 'text-[#EA580C]' : 'text-zinc-500 hover:text-zinc-200'
                  }`}
                >
                  {app.pinned ? <PinOff className="w-4 h-4" /> : <Pin className="w-4 h-4" />}
                </button>
              </div>
            </div>
          ))}
          {searchResults.length === 0 && (
            <div className="py-10 text-center text-xs text-zinc-500">No matching PC software</div>
          )}
        </div>
      ) : (
        /* Clean Direct Launch Grid with Real Custom App Icons (No boxed initials) */
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {pinned.map((app) => (
            <div key={app.id} className="group relative">
              <button
                type="button"
                onClick={() => session.launchApp(app.id)}
                className="btn-specular w-full h-28 rounded-2xl p-4 flex flex-col items-start justify-between text-left active:scale-[0.98] transition-all overflow-hidden"
              >
                <DesktopAppIcon executable={app.executable} size={28} />
                <div className="w-full min-w-0">
                  <p className="text-sm font-medium text-zinc-100 truncate">{app.name}</p>
                  <p className="text-[11px] font-mono text-zinc-500 truncate mt-0.5">
                    {app.executable}
                  </p>
                </div>
              </button>
              <button
                type="button"
                onClick={() => session.togglePinApp(app.id)}
                aria-label={`Unpin ${app.name}`}
                className="absolute top-2.5 right-2.5 opacity-0 group-hover:opacity-100 focus:opacity-100 w-7 h-7 rounded-lg hover:bg-white/[0.08] flex items-center justify-center text-zinc-500 hover:text-zinc-200 transition-opacity"
              >
                <PinOff className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      <ActionSheet open={isSheetOpen} onClose={closeSheet} title="Add Desktop Shortcut">
        <form onSubmit={handleAdd} className="space-y-3">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Application name (e.g. Ableton Live)"
            className="w-full h-11 px-3.5 rounded-xl bg-[#0B0B0E] text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:ring-1 focus:ring-white/20"
          />
          <input
            type="text"
            value={newExe}
            onChange={(e) => setNewExe(e.target.value)}
            placeholder="Executable (e.g. Live.exe)"
            className="w-full h-11 px-3.5 rounded-xl bg-[#0B0B0E] text-sm font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:ring-1 focus:ring-white/20"
          />
          <RustButton type="submit" variant="primary" size="lg" fullWidth>
            Pin to Desktop Deck
          </RustButton>
        </form>
      </ActionSheet>
    </div>
  );
};
