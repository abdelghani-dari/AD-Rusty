import React, { useState } from 'react';
import {
  Download,
  Fingerprint,
  Images,
  LayoutGrid,
  MonitorSmartphone,
  MousePointer2,
  Send,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useRustySession } from '../hooks/useRustySession';
import { usePWAInstall } from '../hooks/usePWAInstall';
import type { WorkspaceTabId } from '../types/rusty';
import { BrandLogo } from './BrandLogo';
import { DropChatView } from '../views/DropChatView';
import { TouchpadView } from '../views/TouchpadView';
import { AudioMixerView } from '../views/AudioMixerView';
import { AppsProcessView } from '../views/AppsProcessView';
import { MirrorPipView } from '../views/MirrorPipView';
import { GalleryLockView } from '../views/GalleryLockView';

interface MobileCompanionShellProps {
  roomId: string;
  token: string;
  initialTab?: WorkspaceTabId;
  embedded?: boolean;
  onCloseEmbedded?: () => void;
}

const MOBILE_TABS: Array<{
  id: Exclude<WorkspaceTabId, 'connect'>;
  label: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'drop', label: 'Drop', icon: Send },
  { id: 'touchpad', label: 'Pad', icon: MousePointer2 },
  { id: 'audio', label: 'Audio', icon: SlidersHorizontal },
  { id: 'apps', label: 'Apps', icon: LayoutGrid },
  { id: 'mirror', label: 'Mirror', icon: MonitorSmartphone },
  { id: 'gallery', label: 'Lock', icon: Images },
];

export const MobileCompanionShell: React.FC<MobileCompanionShellProps> = ({
  roomId,
  token,
  initialTab = 'drop',
  embedded = false,
  onCloseEmbedded,
}) => {
  const safeInitial: Exclude<WorkspaceTabId, 'connect'> =
    initialTab === 'connect' ? 'drop' : initialTab;
  const [activeTab, setActiveTab] = useState<Exclude<WorkspaceTabId, 'connect'>>(safeInitial);

  const session = useRustySession('mobile', { roomId, token });
  const pwa = usePWAInstall();
  const pcLocked = Boolean(session.state?.proximity.locked);

  return (
    <div
      className={
        embedded
          ? 'flex flex-col h-full bg-[#09090B] text-zinc-100 overflow-hidden'
          : 'min-h-screen flex flex-col bg-[#09090B] text-zinc-100'
      }
    >
      {/* Compact 52px Mobile Top App Bar */}
      <header className="sticky top-0 z-30 h-[52px] px-4 bg-[#0C0C0F]/95 backdrop-blur-md border-b border-white/[0.07] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <BrandLogo size={28} />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-white leading-tight truncate">AD Rusty</p>
            <p className="text-[10px] font-mono text-zinc-400 leading-tight truncate">
              {session.phase === 'connected' ? `Paired · ${roomId}` : 'Linking...'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!embedded && pwa.isInstallable && !pwa.isInstalled && (
            <button
              type="button"
              onClick={() => void pwa.install()}
              className="h-8 px-3 rounded-lg bg-gradient-to-r from-[#FF6B2B] to-[#EA580C] text-[11px] font-semibold text-white flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Install
            </button>
          )}
          {embedded && onCloseEmbedded && (
            <button
              type="button"
              onClick={onCloseEmbedded}
              aria-label="Close phone companion preview"
              className="w-9 h-9 rounded-lg hover:bg-white/[0.08] flex items-center justify-center text-zinc-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </header>

      {/* Instant One-Tap Unlock Banner when paired PC is locked */}
      {pcLocked && (
        <div className="px-4 py-2.5 bg-[#EA580C]/15 border-b border-[#EA580C]/35 flex items-center justify-between gap-3 shrink-0">
          <span className="text-xs font-medium text-zinc-100">Windows PC is locked</span>
          <button
            type="button"
            onClick={() => session.approveUnlock('Biometric')}
            className="h-8 px-3 rounded-lg bg-[#EA580C] hover:bg-[#F97316] text-xs font-semibold text-white flex items-center gap-1.5 whitespace-nowrap"
          >
            <Fingerprint className="w-3.5 h-3.5" />
            Tap to Unlock
          </button>
        </div>
      )}

      {/* Main Scrollable Viewport */}
      <main className="flex-1 overflow-y-auto px-3.5 py-4 pb-20">
        {session.phase === 'error' ? (
          <div className="py-16 text-center max-w-xs mx-auto">
            <p className="text-sm font-semibold text-white">Pairing Session Expired</p>
            <p className="text-xs text-zinc-400 mt-1.5">{session.errorMsg}</p>
          </div>
        ) : (
          <>
            {activeTab === 'drop' && <DropChatView session={session} selfRole="mobile" />}
            {activeTab === 'touchpad' && <TouchpadView session={session} isMobile />}
            {activeTab === 'audio' && <AudioMixerView session={session} />}
            {activeTab === 'apps' && <AppsProcessView session={session} />}
            {activeTab === 'mirror' && <MirrorPipView session={session} selfRole="mobile" />}
            {activeTab === 'gallery' && <GalleryLockView session={session} selfRole="mobile" />}
          </>
        )}
      </main>

      {/* Fixed Thumb-Zone Bottom Navigation Bar (60px, >=44px tap targets) */}
      <nav
        aria-label="Mobile Companion Navigation"
        className={`${
          embedded ? 'sticky bottom-0' : 'fixed bottom-0 left-0 right-0'
        } z-30 h-[60px] bg-[#0C0C0F]/95 backdrop-blur-md border-t border-white/[0.07] grid grid-cols-6 items-center px-1 shrink-0`}
      >
        {MOBILE_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-1 rounded-lg transition-colors ${
                active ? 'text-[#FF7A33]' : 'text-zinc-500 hover:text-zinc-200'
              }`}
            >
              <Icon className="w-[19px] h-[19px]" />
              <span className="text-[10px] font-medium leading-none">{tab.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
