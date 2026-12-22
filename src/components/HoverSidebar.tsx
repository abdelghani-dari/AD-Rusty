import React, { useState } from 'react';
import {
  Activity,
  Download,
  Fingerprint,
  Images,
  LayoutGrid,
  Link2,
  MessageCircle,
  PictureInPicture2,
  Pointer,
  QrCode,
  SlidersHorizontal,
  Smartphone,
  Unlink2,
} from 'lucide-react';
import type { RoomPeer, WorkspaceTabId } from '../types/rusty';
import { BrandLogo } from './BrandLogo';

export interface NavTabDefinition {
  id: WorkspaceTabId;
  label: string;
  icon: React.FC<{ className?: string; stroke?: string }>;
}

export const WORKSPACE_TABS: NavTabDefinition[] = [
  { id: 'connect', label: 'Connect', icon: QrCode },
  { id: 'drop', label: 'Messages', icon: MessageCircle },
  { id: 'touchpad', label: 'Touchpad', icon: Pointer },
  { id: 'audio', label: 'Audio', icon: SlidersHorizontal },
  { id: 'apps', label: 'Apps', icon: LayoutGrid },
  { id: 'processes', label: 'Processes', icon: Activity },
  { id: 'pip', label: 'Video PiP', icon: PictureInPicture2 },
  { id: 'mirror', label: 'Mirror', icon: Smartphone },
  { id: 'gallery', label: 'Gallery', icon: Images },
  { id: 'lock', label: 'Lock', icon: Fingerprint },
];

interface HoverSidebarProps {
  activeTab: WorkspaceTabId;
  onSelectTab: (tab: WorkspaceTabId) => void;
  remotePeer?: RoomPeer;
  canInstallPwa?: boolean;
  onInstallPwa?: () => void;
}

export const HoverSidebar: React.FC<HoverSidebarProps> = ({
  activeTab,
  onSelectTab,
  remotePeer,
  canInstallPwa,
  onInstallPwa,
}) => {
  const [expanded, setExpanded] = useState(false);
  const connected = Boolean(remotePeer);

  return (
    <aside
      onMouseEnter={() => setExpanded(true)}
      onMouseLeave={() => setExpanded(false)}
      onFocus={() => setExpanded(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setExpanded(false);
        }
      }}
      style={{ width: expanded ? 212 : 68 }}
      className="fixed inset-y-0 left-0 z-40 hidden md:flex flex-col justify-between bg-[#0B0B0E] border-r border-white/[0.06] transition-[width] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] overflow-hidden select-none"
      aria-label="Workspace Navigation"
    >
      {/* userSpaceOnUse gradient guarantees straight horizontal/vertical SVG strokes (like Audio Sliders) always render */}
      <svg width="0" height="0" className="absolute pointer-events-none" aria-hidden="true">
        <defs>
          <linearGradient id="rusty-icon-grad" gradientUnits="userSpaceOnUse" x1="2" y1="2" x2="22" y2="22">
            <stop offset="0%" stopColor="#FF8E47" />
            <stop offset="55%" stopColor="#EA580C" />
            <stop offset="100%" stopColor="#9A3412" />
          </linearGradient>
        </defs>
      </svg>

      <div className="flex flex-col min-h-0 overflow-hidden">
        {/* Clean Logo with zero box or background */}
        <div className="h-[64px] flex items-center px-[18px] shrink-0 overflow-hidden">
          <button
            type="button"
            onClick={() => onSelectTab('connect')}
            className="flex items-center gap-3 min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C] rounded-lg"
          >
            <BrandLogo size={32} />
            <span
              className={`font-display font-bold text-[15px] tracking-tight text-white whitespace-nowrap transition-opacity duration-150 ${
                expanded ? 'opacity-100' : 'opacity-0 pointer-events-none'
              }`}
            >
              AD Rusty
            </span>
          </button>
        </div>

        {/* 10 Minimalist Tool Icons — strictly overflow-x-hidden */}
        <nav className="py-2 px-2.5 space-y-0.5 overflow-y-auto overflow-x-hidden">
          {WORKSPACE_TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelectTab(tab.id)}
                title={expanded ? undefined : tab.label}
                aria-current={isActive ? 'page' : undefined}
                className={`group w-full h-10 rounded-xl flex items-center px-3 gap-3.5 overflow-hidden transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C] ${
                  isActive
                    ? 'bg-white/[0.06] text-white'
                    : 'text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.03]'
                }`}
              >
                <span className="w-6 h-6 flex items-center justify-center shrink-0">
                  <Icon
                    className="w-[19px] h-[19px]"
                    stroke={isActive ? 'url(#rusty-icon-grad)' : 'currentColor'}
                  />
                </span>
                <span
                  className={`text-[13px] font-medium whitespace-nowrap transition-opacity duration-150 ${
                    expanded ? 'opacity-100' : 'opacity-0 pointer-events-none'
                  } ${isActive ? 'text-white font-semibold' : ''}`}
                >
                  {tab.label}
                </span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Bottom Connected/Disconnected Icon + Subtle Remote Device Label */}
      <div className="p-2.5 space-y-1.5 border-t border-white/[0.05] shrink-0 overflow-hidden">
        {canInstallPwa && onInstallPwa && (
          <button
            type="button"
            onClick={onInstallPwa}
            title="Install App"
            className="w-full h-9 rounded-xl flex items-center px-3 gap-3.5 text-xs font-medium text-zinc-300 hover:text-white hover:bg-white/[0.05] overflow-hidden transition-colors"
          >
            <Download className="w-[17px] h-[17px] shrink-0 text-zinc-400" />
            <span
              className={`whitespace-nowrap transition-opacity duration-150 ${
                expanded ? 'opacity-100' : 'opacity-0 pointer-events-none'
              }`}
            >
              Install App
            </span>
          </button>
        )}

        <div
          title={connected ? `Connected to ${remotePeer?.name}` : 'No device connected'}
          className="h-10 px-3 flex items-center gap-3.5 overflow-hidden"
        >
          <span className="w-6 h-6 flex items-center justify-center shrink-0">
            {connected ? (
              <Link2 className="w-[17px] h-[17px] text-[#EA580C]" />
            ) : (
              <Unlink2 className="w-[17px] h-[17px] text-zinc-600" />
            )}
          </span>
          <div
            className={`min-w-0 transition-opacity duration-150 ${
              expanded ? 'opacity-100' : 'opacity-0 pointer-events-none'
            }`}
          >
            <p className="text-[11px] font-medium text-zinc-300 leading-tight whitespace-nowrap truncate">
              {connected ? 'Connected' : 'Disconnected'}
            </p>
            <p className="text-[10px] text-zinc-500/80 leading-tight whitespace-nowrap truncate">
              {connected
                ? `${remotePeer?.role === 'mobile' ? 'Phone' : 'PC'} · ${remotePeer?.name}`
                : 'No paired device'}
            </p>
          </div>
        </div>
      </div>
    </aside>
  );
};
