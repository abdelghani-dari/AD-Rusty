import React, { useState } from 'react';
import {
  QrCode,
  Send,
  MousePointer2,
  SlidersHorizontal,
  LayoutGrid,
  MonitorSmartphone,
  Images,
  Download,
} from 'lucide-react';
import type { WorkspaceTabId } from '../types/rusty';
import { BrandLogo } from './BrandLogo';

export interface NavTabDefinition {
  id: WorkspaceTabId;
  label: string;
  shortDesc: string;
  icon: React.FC<{ className?: string; stroke?: string }>;
}

export const WORKSPACE_TABS: NavTabDefinition[] = [
  {
    id: 'connect',
    label: 'Connect Hub',
    shortDesc: 'All-in-One QR & Bridge',
    icon: QrCode,
  },
  {
    id: 'drop',
    label: 'Drop & Chat',
    shortDesc: 'LAN Chat, Files & Clipboard',
    icon: Send,
  },
  {
    id: 'touchpad',
    label: 'Touchpad',
    shortDesc: '120Hz Trackpad & Macros',
    icon: MousePointer2,
  },
  {
    id: 'audio',
    label: 'Audio & I/O',
    shortDesc: 'Per-App Mixer & Devices',
    icon: SlidersHorizontal,
  },
  {
    id: 'apps',
    label: 'Apps & Tasks',
    shortDesc: 'Launcher & Processes',
    icon: LayoutGrid,
  },
  {
    id: 'mirror',
    label: 'Mirror & PiP',
    shortDesc: 'scrcpy & Video PiP',
    icon: MonitorSmartphone,
  },
  {
    id: 'gallery',
    label: 'Gallery & Lock',
    shortDesc: 'Phone Photos & Auto-Lock',
    icon: Images,
  },
];

interface HoverSidebarProps {
  activeTab: WorkspaceTabId;
  onSelectTab: (tab: WorkspaceTabId) => void;
  phoneConnected: boolean;
  bridgeConnected: boolean;
  onInstallPwa?: () => void;
  canInstallPwa?: boolean;
}

export const HoverSidebar: React.FC<HoverSidebarProps> = ({
  activeTab,
  onSelectTab,
  phoneConnected,
  bridgeConnected,
  onInstallPwa,
  canInstallPwa,
}) => {
  const [expanded, setExpanded] = useState(false);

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
      style={{ width: expanded ? 228 : 72 }}
      className="fixed inset-y-0 left-0 z-40 hidden md:flex flex-col justify-between bg-[#0C0C0F]/95 backdrop-blur-md border-r border-white/[0.07] transition-[width] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] overflow-hidden select-none"
      aria-label="Primary Workspace Navigation"
    >
      {/* Shared SVG Dark-Orange Gradient for Active Tab Icons */}
      <svg width="0" height="0" className="absolute" aria-hidden="true">
        <defs>
          <linearGradient id="rusty-icon-grad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#FF8A3D" />
            <stop offset="52%" stopColor="#EA580C" />
            <stop offset="100%" stopColor="#9A3412" />
          </linearGradient>
        </defs>
      </svg>

      <div>
        {/* Brand Row */}
        <div className="h-[68px] flex items-center px-[18px] border-b border-white/[0.06]">
          <button
            type="button"
            onClick={() => onSelectTab('connect')}
            className="flex items-center gap-3 min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C] rounded-xl"
          >
            <BrandLogo size={36} />
            <span
              className={`font-display font-bold text-[15px] tracking-tight text-white whitespace-nowrap transition-opacity duration-150 ${
                expanded ? 'opacity-100' : 'opacity-0 pointer-events-none'
              }`}
            >
              AD Rusty
            </span>
          </button>
        </div>

        {/* 7 Streamlined Navigation Destinations */}
        <nav className="py-4 px-3 space-y-1">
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
                className={`group relative w-full h-11 rounded-xl flex items-center px-3 gap-3.5 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C] ${
                  isActive
                    ? 'bg-gradient-to-r from-[#EA580C]/[0.16] via-[#EA580C]/[0.07] to-transparent text-white'
                    : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.04]'
                }`}
              >
                <span className="w-6 h-6 flex items-center justify-center shrink-0">
                  <Icon
                    className="w-[21px] h-[21px] transition-transform duration-150 group-hover:scale-105"
                    stroke={isActive ? 'url(#rusty-icon-grad)' : 'currentColor'}
                  />
                </span>
                <span
                  className={`text-[13.5px] font-medium whitespace-nowrap transition-opacity duration-150 ${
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

      {/* Bottom Real Connection Summary & Optional PWA Install */}
      <div className="p-3 border-t border-white/[0.06] space-y-2">
        {canInstallPwa && onInstallPwa && (
          <button
            type="button"
            onClick={onInstallPwa}
            className="w-full h-10 rounded-xl flex items-center px-3 gap-3 text-xs font-medium text-[#FF8A3D] bg-[#EA580C]/10 hover:bg-[#EA580C]/20 transition-colors"
            title="Install AD Rusty App"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span
              className={`whitespace-nowrap transition-opacity duration-150 ${
                expanded ? 'opacity-100' : 'opacity-0 pointer-events-none'
              }`}
            >
              Install Desktop App
            </span>
          </button>
        )}

        <div className="h-10 px-3 flex items-center gap-3 text-xs text-zinc-400">
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              phoneConnected ? 'bg-[#F97316]' : 'bg-zinc-600'
            }`}
          />
          <span
            className={`whitespace-nowrap truncate transition-opacity duration-150 ${
              expanded ? 'opacity-100' : 'opacity-0 pointer-events-none'
            }`}
          >
            {phoneConnected
              ? bridgeConnected
                ? 'Phone + Bridge linked'
                : 'Phone linked'
              : 'Waiting for scan'}
          </span>
        </div>
      </div>
    </aside>
  );
};
