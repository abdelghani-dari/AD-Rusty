import React, { useEffect, useRef, useState } from 'react';
import {
  BatteryCharging,
  ChevronDown,
  Clipboard,
  Download,
  Fingerprint,
  FolderOpen,
  Gauge,
  Home,
  Keyboard,
  KeyRound,
  LayoutGrid,
  MonitorSmartphone,
  PictureInPicture2,
  QrCode,
  Settings,
  Tv,
  Volume2,
  Wifi,
  Zap,
} from 'lucide-react';
import type { PeerDeviceTelemetry, RoomPeer, WorkspaceTabId } from '../types/rusty';
import { useAppPreferences } from '../hooks/useAppPreferences';
import { BrandLogo } from './BrandLogo';
import { MessagesChatIcon, TabCountBadge, TabDotBadge } from './CustomIcons';
import { FluentIcon, PhoneIllustration, type FluentIconId } from './FluentIllustrations';
import { OverlayScrollArea } from './OverlayScrollArea';

export interface NavTabDefinition {
  id: WorkspaceTabId;
  label: string;
  icon: React.FC<{ className?: string; stroke?: string; fill?: string }>;
}

/**
 * Desktop-only workspace navigation — excludes phone-only Touchpad & Processes.
 */
export const WORKSPACE_TABS: NavTabDefinition[] = [
  { id: 'connect', label: 'Home', icon: QrCode },
  { id: 'koora', label: 'Koora Live', icon: Tv },
  { id: 'drop', label: 'Messages', icon: MessagesChatIcon },
  { id: 'keyboard', label: 'Keyboard', icon: Keyboard },
  { id: 'mirror', label: 'Mirror', icon: MonitorSmartphone },
  { id: 'audio', label: 'Audio', icon: Volume2 },
  { id: 'apps', label: 'Apps', icon: LayoutGrid },
  { id: 'pip', label: 'Video PiP', icon: PictureInPicture2 },
  { id: 'gallery', label: 'Files & Gallery', icon: FolderOpen },
  { id: 'clipboard', label: 'Clipboard', icon: Clipboard },
  { id: 'handoff', label: 'Handoff', icon: Zap },
  { id: 'otp', label: 'OTP & 2FA', icon: KeyRound },
  { id: 'network', label: 'Wi-Fi Monitor', icon: Wifi },
  { id: 'boost', label: 'Boost & Clean', icon: Gauge },
  { id: 'lock', label: 'Lock', icon: Fingerprint },
];

export const ALL_TAB_LABELS: Record<WorkspaceTabId, string> = {
  connect: 'Home',
  drop: 'Messages',
  clipboard: 'Clipboard',
  handoff: 'Handoff',
  otp: 'OTP & 2FA',
  touchpad: 'Touchpad',
  keyboard: 'Keyboard',
  audio: 'Audio',
  apps: 'Apps',
  processes: 'Processes',
  pip: 'Video PiP',
  mirror: 'Mirror',
  gallery: 'Files & Gallery',
  network: 'Wi-Fi Monitor',
  boost: 'Boost & Clean',
  koora: 'Koora Live',
  lock: 'Lock',
  settings: 'Settings',
};

const PINNED_TAB_IDS: WorkspaceTabId[] = ['connect', 'koora', 'drop'];

interface SidebarGroupDef {
  id: 'control' | 'share' | 'system';
  label: string;
  tabIds: WorkspaceTabId[];
}

const SIDEBAR_GROUPS: SidebarGroupDef[] = [
  {
    id: 'control',
    label: 'Control & Input',
    tabIds: ['keyboard', 'mirror', 'audio', 'apps', 'pip'],
  },
  {
    id: 'share',
    label: 'Share & Sync',
    tabIds: ['gallery', 'clipboard', 'handoff', 'otp'],
  },
  {
    id: 'system',
    label: 'System & Network',
    tabIds: ['network', 'boost', 'lock'],
  },
];

const SIDEBAR_GROUPS_STORAGE_KEY = 'ad_rusty_sidebar_groups_v1';

function loadGroupOpenState(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(SIDEBAR_GROUPS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, boolean>;
      if (parsed && typeof parsed === 'object') {
        return {
          control: parsed.control !== false,
          share: parsed.share !== false,
          system: parsed.system !== false,
        };
      }
    }
  } catch {
    // Ignore
  }
  return { control: true, share: true, system: true };
}

export type TabBadgeMap = Partial<Record<WorkspaceTabId, number | boolean>>;

interface HoverSidebarProps {
  activeTab: WorkspaceTabId;
  onSelectTab: (tab: WorkspaceTabId) => void;
  remotePeer?: RoomPeer;
  peerTelemetry?: PeerDeviceTelemetry | null;
  pingMs?: number | null;
  badges?: TabBadgeMap;
  hiddenTabs?: WorkspaceTabId[];
  canInstallPwa?: boolean;
  onInstallPwa?: () => void;
}

export const HoverSidebar: React.FC<HoverSidebarProps> = ({
  activeTab,
  onSelectTab,
  remotePeer,
  peerTelemetry,
  pingMs,
  badges,
  hiddenTabs,
  canInstallPwa,
  onInstallPwa,
}) => {
  const { illustrationMode } = useAppPreferences();
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(loadGroupOpenState);
  const [hoveredGroupId, setHoveredGroupId] = useState<string | null>(null);
  const navRef = useRef<HTMLDivElement | null>(null);
  const groupRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const isSettingsActive = activeTab === 'settings';
  const hiddenSet = new Set<WorkspaceTabId>(hiddenTabs || []);

  const tabMap = new Map<WorkspaceTabId, NavTabDefinition>();
  for (const t of WORKSPACE_TABS) {
    if (!hiddenSet.has(t.id)) tabMap.set(t.id, t);
  }

  // Ensure the group containing the active tab is always expanded
  useEffect(() => {
    const owner = SIDEBAR_GROUPS.find((g) => g.tabIds.includes(activeTab));
    if (owner && !openGroups[owner.id]) {
      setOpenGroups((prev) => ({ ...prev, [owner.id]: true }));
    }
  }, [activeTab]);

  const toggleGroup = (groupId: string) => {
    setOpenGroups((prev) => {
      const willOpen = prev[groupId] === false;
      const next = { ...prev, [groupId]: willOpen };
      try {
        localStorage.setItem(SIDEBAR_GROUPS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore
      }
      if (willOpen) {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            const navEl = navRef.current;
            const grpEl = groupRefs.current[groupId];
            if (!navEl || !grpEl) return;
            const navRect = navEl.getBoundingClientRect();
            const grpRect = grpEl.getBoundingClientRect();
            if (grpRect.bottom > navRect.bottom) {
              const delta = grpRect.bottom - navRect.bottom + 12;
              const maxScroll = Math.max(0, grpRect.top - navRect.top - 8);
              navEl.scrollBy({
                top: Math.min(delta, maxScroll > 0 ? Math.max(delta, maxScroll) : delta),
                behavior: 'smooth',
              });
            }
          });
        });
      }
      return next;
    });
  };

  const pinnedTabs = PINNED_TAB_IDS.map((id) => tabMap.get(id)).filter(
    (t): t is NavTabDefinition => Boolean(t)
  );

  const peerDisplayName = peerTelemetry?.deviceName || remotePeer?.name || '';
  const peerBattery = peerTelemetry?.batteryPercent ?? null;
  const peerCharging = Boolean(peerTelemetry?.charging);

  const renderTabButton = (tab: NavTabDefinition, groupId?: string) => {
    const Icon = tab.id === 'connect' && remotePeer ? Home : tab.icon;
    const isActive = activeTab === tab.id;
    const badge = badges?.[tab.id];
    const badgeCount = typeof badge === 'number' ? badge : 0;
    const showDot = badge === true;

    return (
      <button
        key={tab.id}
        type="button"
        onClick={() => onSelectTab(tab.id)}
        onMouseEnter={() => {
          if (groupId) setHoveredGroupId(groupId);
        }}
        onMouseLeave={() => {
          if (groupId) setHoveredGroupId((prev) => (prev === groupId ? null : prev));
        }}
        aria-current={isActive ? 'page' : undefined}
        className={`group w-full ${groupId ? 'h-[37px]' : 'h-[39px]'} rounded-xl flex items-center px-3 gap-3 outline-none focus:outline-none transition-colors duration-150 cursor-pointer ${
          isActive
            ? 'bg-white/[0.04] text-white'
            : 'text-[#8B97AD] hover:text-white/95 hover:bg-white/[0.025]'
        }`}
      >
        <span className="relative w-[22px] h-[22px] flex items-center justify-center shrink-0 overflow-visible">
          {illustrationMode ? (
            <FluentIcon
              id={(tab.id === 'connect' && remotePeer ? 'home' : tab.id) as FluentIconId}
              size={21}
              className={`transition-transform duration-150 ${isActive ? 'scale-105 opacity-100' : 'opacity-90 group-hover:opacity-100'}`}
            />
          ) : (
            <Icon
              stroke={isActive ? 'url(#ad-active-icon-gradient)' : 'currentColor'}
              className="w-[19px] h-[19px] transition-colors duration-150"
            />
          )}
          {badgeCount > 0 ? (
            <TabCountBadge count={badgeCount} ringColor="#0F1622" />
          ) : showDot ? (
            <TabDotBadge show ringColor="#0F1622" />
          ) : null}
        </span>
        <span
          className={`text-[13px] font-medium whitespace-nowrap truncate transition-colors duration-150 ${
            isActive ? 'text-white' : ''
          }`}
        >
          {tab.label}
        </span>
      </button>
    );
  };

  return (
    <div className="relative h-full shrink-0 z-30 hidden md:flex">
      <aside
        data-snow-frost="sidebar"
        style={{ width: 228 }}
        className="relative h-full flex flex-col justify-between floating-sidebar rounded-[22px] select-none overflow-hidden"
        aria-label="Workspace Navigation"
      >
        <div className="relative z-10 flex-1 flex flex-col min-h-0">
          {/* Clean Brand Header */}
          <div className="h-[54px] flex items-center px-[16px] shrink-0">
            <button
              type="button"
              onClick={() => onSelectTab('connect')}
              className="flex items-center gap-2.5 min-w-0 outline-none focus:outline-none rounded-xl cursor-pointer"
            >
              <span className="w-7 h-7 flex items-center justify-center shrink-0">
                <BrandLogo size={26} forceLight />
              </span>
              <span className="font-display font-bold text-[15px] tracking-tight text-white whitespace-nowrap">
                AD Rusty
              </span>
            </button>
          </div>

          {/* Borderless Connected Device Tile with Phone Illustration */}
          <div className="px-2.5 pb-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onSelectTab('connect')}
              className={`w-full rounded-xl transition-colors flex items-center gap-2.5 px-2.5 py-2 cursor-pointer text-left ${
                remotePeer
                  ? 'bg-[var(--accent-soft)] hover:brightness-110'
                  : 'bg-white/[0.03] hover:bg-white/[0.05]'
              }`}
            >
              <PhoneIllustration connected={Boolean(remotePeer)} size={30} />

              <div className="min-w-0 flex-1">
                <p className="text-[12.5px] font-medium text-white truncate leading-tight">
                  {remotePeer ? peerDisplayName : 'Not paired'}
                </p>
                <p className="text-[10.5px] text-[#8B97AD] truncate flex items-center gap-1 mt-0.5">
                  {remotePeer ? (
                    <>
                      {pingMs != null && <span>{pingMs} ms</span>}
                      {pingMs != null && peerBattery != null && <span>·</span>}
                      {peerBattery != null ? (
                        <span className="inline-flex items-center gap-0.5">
                          {peerCharging && <BatteryCharging className="w-3 h-3 text-emerald-400" />}
                          {peerBattery}%
                        </span>
                      ) : pingMs == null ? (
                        <span>Connected</span>
                      ) : null}
                    </>
                  ) : (
                    <span>Pair a device</span>
                  )}
                </p>
              </div>
            </button>
          </div>

          <div className="mx-3 h-px bg-white/[0.05] shrink-0" />

          {/* Navigation: Pinned Top Favorites + 3 Collapsible Chevron Groups */}
          <OverlayScrollArea
            scrollRef={navRef}
            className="flex-1 min-h-0"
            viewportClassName="pt-2 pb-2 pl-2.5 pr-2"
            thumbRightClass="right-[2px]"
            containOverscroll
          >
            <nav aria-label="Workspace sections" className="space-y-2">
              {/* Pinned Top Favorites */}
              <div className="space-y-0.5">
                {pinnedTabs.map((tab) => renderTabButton(tab))}
              </div>

              {/* Collapsible Chevron Groups with smart child->header hover coupling */}
              {SIDEBAR_GROUPS.map((group) => {
                const items = group.tabIds
                  .map((id) => tabMap.get(id))
                  .filter((t): t is NavTabDefinition => Boolean(t));
                if (items.length === 0) return null;

                const isOpen = openGroups[group.id] !== false;
                const groupHasBadge = items.some((t) => Boolean(badges?.[t.id]));
                const isGroupHovered = hoveredGroupId === group.id;

                return (
                  <div
                    key={group.id}
                    ref={(el) => {
                      groupRefs.current[group.id] = el;
                    }}
                    className="pt-1.5 border-t border-white/[0.04]"
                  >
                    <button
                      type="button"
                      onClick={() => toggleGroup(group.id)}
                      aria-expanded={isOpen}
                      className={`w-full px-2.5 py-1.5 mb-0.5 flex items-center justify-between text-[11px] font-medium tracking-wide transition-colors duration-150 cursor-pointer ${
                        isGroupHovered
                          ? 'text-white/90'
                          : 'text-[#6F7C92] hover:text-[#B4C0D4]'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 truncate">
                        <span className="truncate">{group.label}</span>
                        {!isOpen && groupHasBadge && (
                          <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent-core)] shrink-0" />
                        )}
                      </span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${
                          isOpen ? 'rotate-0' : '-rotate-90'
                        }`}
                      />
                    </button>

                    {isOpen && (
                      <div className="space-y-0.5">
                        {items.map((tab) => renderTabButton(tab, group.id))}
                      </div>
                    )}
                  </div>
                );
              })}
            </nav>
          </OverlayScrollArea>
        </div>

        {/* Bottom Settings & Install */}
        <div className="relative z-10 p-2.5 space-y-1 border-t border-white/[0.05] shrink-0">
          {canInstallPwa && onInstallPwa && (
            <button
              type="button"
              onClick={onInstallPwa}
              className="w-full h-[37px] rounded-xl flex items-center px-3 gap-3 text-[#8B97AD] hover:text-white/95 hover:bg-white/[0.032] outline-none focus:outline-none transition-colors cursor-pointer"
            >
              <span className="w-[22px] h-[22px] flex items-center justify-center shrink-0">
                {illustrationMode ? (
                  <FluentIcon id="download" size={21} />
                ) : (
                  <Download className="w-[19px] h-[19px]" stroke="currentColor" />
                )}
              </span>
              <span className="text-[13px] font-medium whitespace-nowrap">Install App</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onSelectTab('settings')}
            aria-current={isSettingsActive ? 'page' : undefined}
            className={`group w-full h-[39px] rounded-xl flex items-center px-3 gap-3 outline-none focus:outline-none transition-colors cursor-pointer ${
              isSettingsActive
                ? 'bg-white/[0.04] text-white'
                : 'text-[#8B97AD] hover:text-white/95 hover:bg-white/[0.025]'
            }`}
          >
            <span className="relative w-[22px] h-[22px] flex items-center justify-center shrink-0 overflow-visible">
              {illustrationMode ? (
                <FluentIcon
                  id="settings"
                  size={21}
                  className={`transition-transform duration-150 ${isSettingsActive ? 'scale-105 opacity-100' : 'opacity-90 group-hover:opacity-100'}`}
                />
              ) : (
                <Settings
                  stroke={isSettingsActive ? 'url(#ad-active-icon-gradient)' : 'currentColor'}
                  className="w-[19px] h-[19px]"
                />
              )}
              {badges?.settings === true && <TabDotBadge show ringColor="#0F1622" />}
            </span>
            <span
              className={`text-[13px] font-medium whitespace-nowrap ${
                isSettingsActive ? 'text-white' : ''
              }`}
            >
              Settings
            </span>
          </button>
        </div>
      </aside>
    </div>
  );
};
