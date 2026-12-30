import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BellRing,
  ChevronRight,
  Flashlight,
  Gauge,
  Keyboard,
  Lock,
  Moon,
  Palette,
  QrCode,
  Search,
  Settings,
  Snowflake,
  Unplug,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import type { WorkspaceTabId } from '../types/rusty';
import { WORKSPACE_TABS } from './HoverSidebar';
import { useAppPreferences } from '../hooks/useAppPreferences';
import { FluentIcon, ThemedIcon, type FluentIconId } from './FluentIllustrations';
import { DisconnectConfirmDialog } from './DisconnectConfirmDialog';

interface CommandItem {
  id: string;
  label: string;
  subtitle?: string;
  category: 'Pages' | 'Device Controls' | 'Preferences';
  keywords: string;
  icon: React.FC<{ className?: string }>;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  session: RustySessionApi;
  onSelectTab: (tab: WorkspaceTabId) => void;
  onOpenQr: () => void;
  hiddenTabs?: WorkspaceTabId[];
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  session,
  onSelectTab,
  onOpenQr,
  hiddenTabs,
}) => {
  const { setAppTheme, snowMode, setSnowMode, illustrationMode } = useAppPreferences();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [disconnectConfirmOpen, setDisconnectConfirmOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const remoteConnected = Boolean(session.state?.peers.some((p) => p.role === 'mobile'));
  const peerTel = session.peerTelemetry;
  const peerName = peerTel?.deviceName || session.state?.peers.find((p) => p.role === 'mobile')?.name || 'Phone';
  const hiddenSet = useMemo(() => new Set<WorkspaceTabId>(hiddenTabs || []), [hiddenTabs]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const items = useMemo<CommandItem[]>(() => {
    const list: CommandItem[] = [];

    // 1. Pages
    for (const tab of WORKSPACE_TABS) {
      if (hiddenSet.has(tab.id)) continue;
      list.push({
        id: `tab-${tab.id}`,
        label: tab.label,
        subtitle: 'Open page',
        category: 'Pages',
        keywords: `${tab.label} ${tab.id} page open go`,
        icon: tab.icon,
        run: () => onSelectTab(tab.id),
      });
    }
    list.push({
      id: 'tab-settings',
      label: 'Settings',
      subtitle: 'Appearance, updates & permissions',
      category: 'Pages',
      keywords: 'settings preferences theme update',
      icon: Settings,
      run: () => onSelectTab('settings'),
    });

    // 2. Device Controls
    if (remoteConnected) {
      list.push({
        id: 'act-torch',
        label: peerTel?.torchOn ? `Turn Off ${peerName} Flashlight` : `Turn On ${peerName} Flashlight`,
        subtitle: 'Toggle phone torch in real time',
        category: 'Device Controls',
        keywords: 'torch flashlight light lamp camera flash phone',
        icon: Flashlight,
        run: () => session.sendDeviceControl('toggle_torch', { targetRole: 'mobile' }),
      });
      list.push({
        id: 'act-ring',
        label: peerTel?.ringing ? `Stop Ringing ${peerName}` : `Ring ${peerName}`,
        subtitle: 'Play loud find-my-phone alert even on silent',
        category: 'Device Controls',
        keywords: 'ring find phone alarm sound locate',
        icon: BellRing,
        run: () =>
          session.sendDeviceControl(peerTel?.ringing ? 'stop_ring' : 'ring_device', {
            targetRole: 'mobile',
          }),
      });
      list.push({
        id: 'act-dnd',
        label: peerTel?.dndOn ? `Turn Off Do Not Disturb on ${peerName}` : `Turn On Do Not Disturb on ${peerName}`,
        subtitle: 'Toggle phone interruption filter',
        category: 'Device Controls',
        keywords: 'dnd do not disturb silent focus mute notifications',
        icon: Moon,
        run: () =>
          session.sendDeviceControl('set_dnd', {
            targetRole: 'mobile',
            enabled: !peerTel?.dndOn,
          }),
      });
      list.push({
        id: 'act-mute-phone',
        label: `Mute ${peerName} Media Volume`,
        subtitle: 'Set phone media audio to 0%',
        category: 'Device Controls',
        keywords: 'mute volume audio sound silent phone',
        icon: VolumeX,
        run: () =>
          session.sendDeviceControl('set_volume', {
            targetRole: 'mobile',
            channel: 'media',
            value: 0,
          }),
      });
      list.push({
        id: 'act-disconnect',
        label: `Disconnect ${peerName}`,
        subtitle: 'End current paired session',
        category: 'Device Controls',
        keywords: 'disconnect unlink unpair close session',
        icon: Unplug,
        run: () => setDisconnectConfirmOpen(true),
      });
    }

    list.push({
      id: 'act-qr',
      label: 'Show Pairing QR Code',
      subtitle: 'Pair a phone or switch devices',
      category: 'Device Controls',
      keywords: 'qr code pair scan connect phone',
      icon: QrCode,
      run: () => onOpenQr(),
    });
    list.push({
      id: 'act-keyboard',
      label: 'Open Direct Keyboard',
      subtitle: 'Toggle-only Arabic & Unicode live keyboard',
      category: 'Device Controls',
      keywords: 'keyboard type arabic unicode live',
      icon: Keyboard,
      run: () => onSelectTab('keyboard'),
    });
    list.push({
      id: 'act-boost',
      label: 'Run Boost & Clean',
      subtitle: 'Free cache & optimize system speed',
      category: 'Device Controls',
      keywords: 'boost clean cache speed ram memory optimize',
      icon: Gauge,
      run: () => onSelectTab('boost'),
    });
    if (!hiddenSet.has('lock')) {
      list.push({
        id: 'act-lock-pc',
        label: 'Lock This PC',
        subtitle: 'Engage workstation lock immediately',
        category: 'Device Controls',
        keywords: 'lock pc screen security sleep',
        icon: Lock,
        run: () => session.lockPc(),
      });
    }
    list.push({
      id: 'act-pc-mute',
      label: session.state?.audio.masterMuted ? 'Unmute PC Master Audio' : 'Mute PC Master Audio',
      subtitle: 'Toggle Windows master volume mute',
      category: 'Device Controls',
      keywords: 'mute unmute pc volume audio speaker',
      icon: session.state?.audio.masterMuted ? Volume2 : VolumeX,
      run: () =>
        session.updateMasterAudio({
          muted: !session.state?.audio.masterMuted,
        }),
    });

    // 3. Preferences
    list.push({
      id: 'pref-slate',
      label: 'Theme: Twin Slate',
      subtitle: 'Deep matte slate dark with steel-blue accent',
      category: 'Preferences',
      keywords: 'theme slate dark blue matte twindesk',
      icon: Palette,
      run: () => setAppTheme('slate'),
    });
    list.push({
      id: 'pref-obsidian',
      label: 'Theme: Obsidian',
      subtitle: 'Deep obsidian dark theme',
      category: 'Preferences',
      keywords: 'theme obsidian black dark',
      icon: Palette,
      run: () => setAppTheme('obsidian'),
    });
    list.push({
      id: 'pref-daylight',
      label: 'Theme: Daylight',
      subtitle: 'Clean light interface',
      category: 'Preferences',
      keywords: 'theme daylight light white',
      icon: Palette,
      run: () => setAppTheme('light'),
    });
    list.push({
      id: 'pref-snow',
      label: snowMode ? 'Disable Header Frost & Snow' : 'Enable Header Frost & Snow',
      subtitle: 'Subtle frost strictly on page headers',
      category: 'Preferences',
      keywords: 'snow frost winter ice header effect',
      icon: Snowflake,
      run: () => setSnowMode(!snowMode),
    });

    return list;
  }, [
    hiddenSet,
    onOpenQr,
    onSelectTab,
    peerName,
    peerTel?.dndOn,
    peerTel?.ringing,
    peerTel?.torchOn,
    remoteConnected,
    session,
    setAppTheme,
    setSnowMode,
    snowMode,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    const terms = q.split(/\s+/).filter(Boolean);
    return items.filter((item) => {
      const hay = `${item.label} ${item.subtitle || ''} ${item.category} ${item.keywords}`.toLowerCase();
      return terms.every((t) => hay.includes(t));
    });
  }, [items, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!open) {
    return (
      <DisconnectConfirmDialog
        open={disconnectConfirmOpen}
        onClose={() => setDisconnectConfirmOpen(false)}
        onConfirm={() => session.disconnectSession()}
        peerName={peerName}
      />
    );
  }

  const executeItem = (item: CommandItem) => {
    onClose();
    item.run();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => (filtered.length > 0 ? (i + 1) % filtered.length : 0));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) =>
        filtered.length > 0 ? (i - 1 + filtered.length) % filtered.length : 0
      );
      return;
    }
    if (e.key === 'Enter' && filtered[activeIndex]) {
      e.preventDefault();
      executeItem(filtered[activeIndex]);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[120] bg-black/55 backdrop-blur-[3px] flex items-start justify-center pt-[12vh] px-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={handleKeyDown}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="w-full max-w-[540px] rounded-[18px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[0_24px_64px_rgba(0,0,0,0.55)] overflow-hidden"
      >
        {/* Search Input Row */}
        <div className="flex items-center gap-3 px-4 h-[52px] border-b border-[var(--border-hairline)]">
          <ThemedIcon kind="search" size={19} sub fallback={<Search className="w-4 h-4 text-[var(--text-muted)] shrink-0" />} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search pages, actions, themes..."
            className="flex-1 bg-transparent border-0 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none shadow-none focus:outline-none focus:ring-0 focus:bg-transparent"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="w-7 h-7 rounded-lg hover:bg-[var(--bg-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)] flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Results */}
        <div className="max-h-[380px] overflow-y-auto p-2 space-y-1">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-[13px] text-[var(--text-muted)]">
              No matching pages or actions for &ldquo;{query}&rdquo;
            </div>
          ) : (
            filtered.map((item, idx) => {
              const Icon = item.icon;
              const selected = idx === activeIndex;
              const prevCategory = idx > 0 ? filtered[idx - 1].category : null;
              const showGroupHeader = item.category !== prevCategory;
              return (
                <React.Fragment key={item.id}>
                  {showGroupHeader && (
                    <div className="px-2.5 pt-2 pb-1 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      {item.category}
                    </div>
                  )}
                  <button
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => executeItem(item)}
                    className={`w-full px-3 py-2.5 rounded-xl flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                      selected
                        ? 'bg-white/[0.06] text-[var(--text-primary)]'
                        : 'bg-white/[0.018] text-[var(--text-secondary)] hover:bg-white/[0.04]'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 bg-white/[0.03] text-[var(--text-secondary)]">
                        {illustrationMode && item.id.startsWith('tab-') ? (
                          <FluentIcon
                            id={(item.id.replace('tab-', '') === 'connect' ? 'home' : item.id.replace('tab-', '')) as FluentIconId}
                            size={19}
                          />
                        ) : (
                          <Icon className={`w-4 h-4 ${selected ? 'text-[var(--text-primary)]' : ''}`} />
                        )}
                      </span>
                      <div className="min-w-0">
                        <p className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                          {item.label}
                        </p>
                        {item.subtitle && (
                          <p className="text-[11px] text-[var(--text-muted)] truncate">
                            {item.subtitle}
                          </p>
                        )}
                      </div>
                    </div>
                    <ChevronRight
                      className={`w-4 h-4 shrink-0 transition-opacity ${
                        selected ? 'text-[var(--text-secondary)] opacity-90' : 'text-[var(--text-muted)] opacity-45'
                      }`}
                    />
                  </button>
                </React.Fragment>
              );
            })
          )}
        </div>

        {/* Footer Hints */}
        <div className="px-4 py-2.5 border-t border-[var(--border-hairline)] flex items-center justify-between text-[11px] text-[var(--text-muted)]">
          <span>Use ↑ ↓ to navigate · Enter to run</span>
          <span>Esc to close</span>
        </div>
      </div>
      <DisconnectConfirmDialog
        open={disconnectConfirmOpen}
        onClose={() => setDisconnectConfirmOpen(false)}
        onConfirm={() => session.disconnectSession()}
        peerName={peerName}
      />
    </div>
  );
};
