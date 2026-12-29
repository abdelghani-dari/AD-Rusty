import React, { useState } from 'react';
import {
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
import type { RoomPeer, WorkspaceTabId } from '../types/rusty';
import { BrandLogo } from './BrandLogo';
import { MessagesChatIcon, TabCountBadge, TabDotBadge } from './CustomIcons';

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
  { id: 'clipboard', label: 'Clipboard', icon: Clipboard },
  { id: 'handoff', label: 'Handoff', icon: Zap },
  { id: 'otp', label: 'OTP & 2FA', icon: KeyRound },
  { id: 'keyboard', label: 'Keyboard', icon: Keyboard },
  { id: 'audio', label: 'Audio', icon: Volume2 },
  { id: 'apps', label: 'Apps', icon: LayoutGrid },
  { id: 'pip', label: 'Video PiP', icon: PictureInPicture2 },
  { id: 'mirror', label: 'Mirror', icon: MonitorSmartphone },
  { id: 'gallery', label: 'Files & Gallery', icon: FolderOpen },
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

export type TabBadgeMap = Partial<Record<WorkspaceTabId, number | boolean>>;

interface HoverSidebarProps {
  activeTab: WorkspaceTabId;
  onSelectTab: (tab: WorkspaceTabId) => void;
  remotePeer?: RoomPeer;
  badges?: TabBadgeMap;
  hiddenTabs?: WorkspaceTabId[];
  canInstallPwa?: boolean;
  onInstallPwa?: () => void;
}

export const HoverSidebar: React.FC<HoverSidebarProps> = ({
  activeTab,
  onSelectTab,
  remotePeer,
  badges,
  hiddenTabs,
  canInstallPwa,
  onInstallPwa,
}) => {
  const [expanded, setExpanded] = useState(false);
  const isSettingsActive = activeTab === 'settings';
  const visibleTabs = hiddenTabs?.length
    ? WORKSPACE_TABS.filter((tab) => !hiddenTabs.includes(tab.id))
    : WORKSPACE_TABS;

  return (
    <div
      onMouseEnter={() => setExpanded(true)}
      onMouseLeave={() => setExpanded(false)}
      onFocus={() => setExpanded(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setExpanded(false);
        }
      }}
      className="relative h-full shrink-0 z-30 hidden md:flex pl-3.5 -ml-3.5"
    >
      <aside
        data-snow-frost="sidebar"
        style={{ width: expanded ? 224 : 68 }}
        className="relative h-full flex flex-col justify-between floating-sidebar rounded-[24px] transition-[width] duration-250 ease-[cubic-bezier(0.16,1,0.3,1)] select-none overflow-hidden"
        aria-label="Workspace Navigation"
      >
      {/* Subtle low-opacity inner sheen */}
      <div className="floating-sidebar-glow" aria-hidden="true" />

      {/* userSpaceOnUse gradient guarantees straight horizontal/vertical SVG strokes always render */}
      <svg width="0" height="0" className="absolute pointer-events-none" aria-hidden="true">
        <defs>
          <linearGradient id="rusty-icon-grad" gradientUnits="userSpaceOnUse" x1="2" y1="2" x2="22" y2="22">
            <stop offset="0%" stopColor="#FF9852" />
            <stop offset="52%" stopColor="#EA580C" />
            <stop offset="100%" stopColor="#B84308" />
          </linearGradient>
        </defs>
      </svg>

      <div className="relative z-10 flex-1 flex flex-col min-h-0">
        {/* Clean Brand Logo Header */}
        <div className="h-[62px] flex items-center px-[18px] shrink-0">
          <button
            type="button"
            onClick={() => onSelectTab('connect')}
            className="flex items-center gap-3 min-w-0 outline-none focus:outline-none rounded-xl"
          >
            <span className="w-8 h-8 flex items-center justify-center shrink-0">
              <BrandLogo size={30} forceLight />
            </span>
            <span
              className={`font-display font-bold text-[15px] tracking-tight text-white whitespace-nowrap transition-opacity duration-200 ${
                expanded ? 'opacity-100' : 'opacity-0 pointer-events-none'
              }`}
            >
              AD Rusty
            </span>
          </button>
        </div>

        {/* Clean separator below top logo */}
        <div className="mx-3.5 h-px bg-white/[0.08] shrink-0" />

        {/* Top-aligned Workspace Navigation — zero background pill on active item, icon-only orange gradient */}
        <nav className="pt-2.5 pb-1.5 px-2.5 space-y-1 overflow-y-auto overflow-x-hidden no-scrollbar">
          {visibleTabs.map((tab) => {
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
                title={expanded ? undefined : tab.label}
                aria-current={isActive ? 'page' : undefined}
                className={`group w-full h-[42px] rounded-xl flex items-center px-3 gap-3.5 outline-none focus:outline-none transition-colors duration-150 ${
                  isActive
                    ? 'text-white'
                    : 'text-[#8E93A6] hover:text-white/95 hover:bg-white/[0.045]'
                }`}
              >
                <span className="relative w-5 h-5 flex items-center justify-center shrink-0 overflow-visible">
                  <Icon
                    className="w-5 h-5 transition-transform duration-150 group-hover:scale-[1.06]"
                    stroke={isActive ? 'url(#rusty-icon-grad)' : 'currentColor'}
                    fill={isActive ? 'rgba(255, 255, 255, 0.12)' : 'none'}
                  />
                  {badgeCount > 0 ? (
                    <TabCountBadge count={badgeCount} ringColor="#14151C" />
                  ) : showDot ? (
                    <TabDotBadge show ringColor="#14151C" />
                  ) : null}
                </span>
                <span
                  className={`text-[13.5px] whitespace-nowrap transition-opacity duration-200 ${
                    expanded ? 'opacity-100' : 'opacity-0 pointer-events-none'
                  } ${isActive ? 'font-semibold text-white' : 'font-medium'}`}
                >
                  {tab.label}
                </span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Bottom Settings & Install */}
      <div className="relative z-10 p-2.5 space-y-1 border-t border-white/[0.07] shrink-0">
        {canInstallPwa && onInstallPwa && (
          <button
            type="button"
            onClick={onInstallPwa}
            title={expanded ? undefined : 'Install App'}
            className="w-full h-[40px] rounded-xl flex items-center px-3 gap-3.5 text-[#8E93A6] hover:text-white hover:bg-white/[0.045] outline-none focus:outline-none transition-colors"
          >
            <span className="w-5 h-5 flex items-center justify-center shrink-0">
              <Download className="w-5 h-5" />
            </span>
            <span
              className={`text-[13px] font-medium whitespace-nowrap transition-opacity duration-200 ${
                expanded ? 'opacity-100' : 'opacity-0 pointer-events-none'
              }`}
            >
              Install App
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={() => onSelectTab('settings')}
          title={expanded ? undefined : 'Settings'}
          aria-current={isSettingsActive ? 'page' : undefined}
          className={`w-full h-[42px] rounded-xl flex items-center px-3 gap-3.5 outline-none focus:outline-none transition-colors ${
            isSettingsActive
              ? 'text-white'
              : 'text-[#8E93A6] hover:text-white hover:bg-white/[0.045]'
          }`}
        >
          <span className="relative w-5 h-5 flex items-center justify-center shrink-0 overflow-visible">
            <Settings
              className="w-5 h-5"
              stroke={isSettingsActive ? 'url(#rusty-icon-grad)' : 'currentColor'}
              fill={isSettingsActive ? 'rgba(255, 255, 255, 0.12)' : 'none'}
            />
            {badges?.settings === true && <TabDotBadge show ringColor="#14151C" />}
          </span>
          <span
            className={`text-[13.5px] whitespace-nowrap transition-opacity duration-200 ${
              expanded ? 'opacity-100' : 'opacity-0 pointer-events-none'
            } ${isSettingsActive ? 'font-semibold text-white' : 'font-medium'}`}
          >
            Settings
          </span>
        </button>
      </div>
      </aside>
    </div>
  );
};
