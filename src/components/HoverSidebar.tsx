import React, { useState } from 'react';
import {
  Activity,
  Download,
  Fingerprint,
  Images,
  LayoutGrid,
  PictureInPicture2,
  Pointer,
  QrCode,
  Send,
  SlidersHorizontal,
  Smartphone,
} from 'lucide-react';
import type { WorkspaceTabId } from '../types/rusty';
import { BrandLogo } from './BrandLogo';

export interface NavTabDefinition {
  id: WorkspaceTabId;
  label: string;
  icon: React.FC<{ className?: string; stroke?: string }>;
}

export const WORKSPACE_TABS: NavTabDefinition[] = [
  { id: 'connect', label: 'Connect', icon: QrCode },
  { id: 'drop', label: 'Drop', icon: Send },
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
  phoneConnected: boolean;
  canInstallPwa?: boolean;
  onInstallPwa?: () => void;
}

export const HoverSidebar: React.FC<HoverSidebarProps> = ({
  activeTab,
  onSelectTab,
  phoneConnected,
  canInstallPwa,
  onInstallPwa,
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
      style={{ width: expanded ? 212 : 68 }}
      className="fixed inset-y-0 left-0 z-40 hidden md:flex flex-col justify-between bg-[#0B0B0E]/85 backdrop-blur-2xl shadow-[1px_0_0_rgba(255,255,255,0.045)] transition-[width] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] overflow-hidden select-none"
      aria-label="Workspace Navigation"
    >
      {/* Shared SVG Molten Rust Gradient for Active Icon */}
      <svg width="0" height="0" className="absolute" aria-hidden="true">
        <defs>
          <linearGradient id="rusty-icon-grad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#FF8E47" />
            <stop offset="52%" stopColor="#EA580C" />
            <stop offset="100%" stopColor="#9A3412" />
          </linearGradient>
        </defs>
      </svg>

      <div className="flex flex-col min-h-0">
        {/* Brand */}
        <div className="h-[64px] flex items-center px-[16px] shrink-0">
          <button
            type="button"
            onClick={() => onSelectTab('connect')}
            className="flex items-center gap-3 min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF7A33] rounded-xl"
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

        {/* 10 Minimalist Tool Icons */}
        <nav className="py-2 px-2.5 space-y-0.5 overflow-y-auto">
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
                className={`group relative w-full h-10 rounded-xl flex items-center px-3 gap-3.5 transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF7A33] ${
                  isActive
                    ? 'bg-gradient-to-r from-[#EA580C]/[0.18] via-[#EA580C]/[0.06] to-transparent text-white shadow-[inset_0_1px_0_rgba(255,138,61,0.18)]'
                    : 'text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.035]'
                }`}
              >
                <span className="w-6 h-6 flex items-center justify-center shrink-0">
                  <Icon
                    className="w-[19px] h-[19px] transition-transform duration-150 group-hover:scale-105"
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

      {/* Quiet Footer Status */}
      <div className="p-3 space-y-2 shrink-0">
        {canInstallPwa && onInstallPwa && (
          <button
            type="button"
            onClick={onInstallPwa}
            title="Install AD Rusty"
            className="w-full h-9 rounded-xl flex items-center px-3 gap-3 text-xs font-medium text-[#FF8A3D] bg-[#EA580C]/10 hover:bg-[#EA580C]/18 transition-colors"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span
              className={`whitespace-nowrap transition-opacity duration-150 ${
                expanded ? 'opacity-100' : 'opacity-0 pointer-events-none'
              }`}
            >
              Install
            </span>
          </button>
        )}

        <div className="h-9 px-3 flex items-center gap-3 text-xs text-zinc-400">
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              phoneConnected
                ? 'bg-[#FF7A33] shadow-[0_0_10px_rgba(255,122,51,0.85)]'
                : 'bg-zinc-700'
            }`}
          />
          <span
            className={`whitespace-nowrap truncate transition-opacity duration-150 ${
              expanded ? 'opacity-100' : 'opacity-0 pointer-events-none'
            }`}
          >
            {phoneConnected ? 'Phone linked' : 'Unpaired'}
          </span>
        </div>
      </div>
    </aside>
  );
};
