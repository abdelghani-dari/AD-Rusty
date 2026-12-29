import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ChevronLeft, Info, Settings } from 'lucide-react';
import { AppPreferencesProvider, useAppPreferences } from './hooks/useAppPreferences';
import {
  exitNativeApp,
  isNativeCapacitorApp,
  useBackHandler,
  useRootBackHandler,
} from './hooks/useBackStack';
import { patchKooraSession, type KooraSessionSubTab } from './lib/kooraSession';
import { streamDiagnostics } from './lib/streamEngine';
import { AppUpdaterProvider, useSharedUpdater } from './lib/appVersion';
import { BrandLogo } from './components/BrandLogo';
import { FloatingUpdateBadge } from './components/FloatingUpdateBadge';
import { RealisticSnowOverlay } from './components/RealisticSnowOverlay';
import { StreamDiagnosticsModal } from './components/StreamDiagnosticsModal';
import { LiteSettingsView } from './components/LiteSettingsView';
import { KooraLiveView, type KooraMobileDetailState } from './views/KooraLiveView';

function detectHandsetLayout(): boolean {
  if (typeof window === 'undefined') return true;
  if (window.matchMedia('(max-width: 1023px)').matches) return true;
  // Touch phones in landscape inside native Android APK remain in handset mode,
  // while Android TV / Desktop use the wide split-screen layout.
  if (
    isNativeCapacitorApp() &&
    (window.matchMedia('(pointer: coarse)').matches ||
      window.matchMedia('(any-pointer: coarse)').matches)
  ) {
    return true;
  }
  return false;
}

const LiteAppInner: React.FC = () => {
  const { snowMode } = useAppPreferences();
  // Always open directly focused on Channels (Matches is the second tab)
  const [subTab, setSubTabState] = useState<KooraSessionSubTab>('channels');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [streamDiagOpen, setStreamDiagOpen] = useState(false);
  const [mobileDetail, setMobileDetail] = useState<KooraMobileDetailState | null>(null);
  const [isHandset, setIsHandset] = useState<boolean>(() => detectHandsetLayout());
  const [exitToast, setExitToast] = useState(false);
  const lastBackPressRef = useRef<number>(0);
  const isNativeAndroid = isNativeCapacitorApp();
  const updater = useSharedUpdater('mobile');

  const streamDiagSnap = useSyncExternalStore(
    streamDiagnostics.subscribe,
    streamDiagnostics.getSnapshot,
    streamDiagnostics.getSnapshot
  );

  useEffect(() => {
    document.title = 'AD Lite';
    patchKooraSession({ subTab: 'channels' });
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mqWidth = window.matchMedia('(max-width: 1023px)');
    const mqCoarse = window.matchMedia('(pointer: coarse)');
    const sync = () => setIsHandset(detectHandsetLayout());
    sync();
    mqWidth.addEventListener?.('change', sync);
    mqCoarse.addEventListener?.('change', sync);
    return () => {
      mqWidth.removeEventListener?.('change', sync);
      mqCoarse.removeEventListener?.('change', sync);
    };
  }, []);

  const setSubTab = useCallback((next: KooraSessionSubTab) => {
    setSubTabState(next);
    patchKooraSession({ subTab: next });
  }, []);

  useBackHandler(settingsOpen, () => setSettingsOpen(false));

  useRootBackHandler(() => {
    if (settingsOpen) {
      setSettingsOpen(false);
      return;
    }
    if (mobileDetail?.active) {
      mobileDetail.onBack();
      return;
    }
    if (subTab !== 'channels') {
      setSubTab('channels');
      return;
    }
    if (!isNativeCapacitorApp()) return;
    const now = Date.now();
    if (now - lastBackPressRef.current < 1800) {
      setExitToast(false);
      exitNativeApp();
      return;
    }
    lastBackPressRef.current = now;
    setExitToast(true);
    window.setTimeout(() => setExitToast(false), 1800);
  });

  const inWatchDetail = !settingsOpen && Boolean(mobileDetail?.active);
  const showBackButton = settingsOpen || inWatchDetail;
  const headerTitle = settingsOpen
    ? 'Settings'
    : inWatchDetail && mobileDetail?.title
      ? mobileDetail.title
      : 'AD Lite';

  const handleHeaderBack = () => {
    if (settingsOpen) {
      setSettingsOpen(false);
      return;
    }
    if (mobileDetail?.active) {
      mobileDetail.onBack();
    }
  };

  return (
    <div className="relative h-[100dvh] w-full max-w-full overflow-hidden app-canvas text-[var(--text-primary)] flex flex-col select-none">
      <RealisticSnowOverlay enabled={snowMode} />

      {/* Compact single-row header — hidden automatically when video enters fullscreen */}
      <header className="lite-app-header shrink-0 z-30 mobile-status-safe-top app-header border-b border-[var(--border-hairline)]">
        <div className="h-[52px] px-3 flex items-center justify-between gap-2 max-w-[1600px] mx-auto w-full">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            {showBackButton ? (
              <button
                type="button"
                onClick={handleHeaderBack}
                aria-label="Go back"
                className="w-11 h-11 -ml-1.5 rounded-full hover:bg-[var(--bg-subtle)] text-[var(--text-primary)] flex items-center justify-center transition-colors shrink-0 cursor-pointer"
              >
                <ChevronLeft className="w-6 h-6" strokeWidth={2.4} />
              </button>
            ) : (
              <div className="flex items-center gap-2 min-w-0">
                <BrandLogo size={26} />
              </div>
            )}
            <h1 className="font-display text-[15.5px] font-semibold tracking-tight text-[var(--text-primary)] truncate">
              {headerTitle}
            </h1>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {!settingsOpen && !inWatchDetail && (
              <div
                role="tablist"
                aria-label="Live sections"
                className="inline-flex items-center p-0.5 rounded-[10px] bg-[var(--bg-subtle)] border border-[var(--border-hairline)] mr-0.5"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={subTab === 'channels'}
                  onClick={() => setSubTab('channels')}
                  className={`h-8 px-2.5 rounded-[8px] text-[12px] whitespace-nowrap transition-colors cursor-pointer ${
                    subTab === 'channels'
                      ? 'frost-tab-active'
                      : 'text-[var(--text-muted)] font-medium hover:text-[var(--text-primary)]'
                  }`}
                >
                  Channels
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={subTab === 'matches'}
                  onClick={() => setSubTab('matches')}
                  className={`h-8 px-2.5 rounded-[8px] text-[12px] whitespace-nowrap transition-colors cursor-pointer ${
                    subTab === 'matches'
                      ? 'frost-tab-active'
                      : 'text-[var(--text-muted)] font-medium hover:text-[var(--text-primary)]'
                  }`}
                >
                  Matches
                </button>
              </div>
            )}

            {!settingsOpen && (
              <button
                type="button"
                onClick={() => setStreamDiagOpen(true)}
                aria-label="Stream diagnostics"
                className="relative w-11 h-11 rounded-full hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center transition-colors shrink-0 cursor-pointer"
              >
                <Info className="w-[19px] h-[19px]" strokeWidth={2.2} />
                {streamDiagSnap.lastError && (
                  <span className="absolute top-2.5 right-2.5 w-2 h-2 rounded-full bg-red-500 ring-2 ring-[var(--bg-surface)]" />
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() => setSettingsOpen((prev) => !prev)}
              aria-label={settingsOpen ? 'Close settings' : 'Open settings'}
              aria-pressed={settingsOpen}
              className={`w-11 h-11 rounded-full flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                settingsOpen
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-core)]'
                  : 'hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Settings className="w-[19px] h-[19px]" strokeWidth={2.15} />
            </button>
          </div>
        </div>
      </header>

      {/* No z-index stacking context on <main> so fullscreen video overlays cleanly above everything */}
      <main
        className={`flex-1 min-h-0 w-full max-w-[1600px] mx-auto overflow-hidden flex flex-col ${
          settingsOpen ? 'hidden' : 'px-2.5 pt-2 pb-0'
        }`}
      >
        <KooraLiveView
          selfRole={isHandset ? 'mobile' : 'pc'}
          apiBase=""
          activeSubTab={subTab}
          onChangeSubTab={setSubTab}
          onMobileDetailStateChange={setMobileDetail}
          defaultCategory="morocco"
          prioritizeMorocco
        />
      </main>

      {settingsOpen && (
        <main className="flex-1 min-h-0 w-full overflow-y-auto no-scrollbar px-4 py-4">
          <LiteSettingsView isHandset={isHandset} />
        </main>
      )}

      <StreamDiagnosticsModal
        open={streamDiagOpen}
        onClose={() => setStreamDiagOpen(false)}
      />

      {isNativeAndroid && !settingsOpen && !inWatchDetail && (
        <FloatingUpdateBadge updater={updater} positionClass="fixed bottom-5 right-4 z-40" />
      )}

      {exitToast && (
        <div className="fixed bottom-8 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full surface-elevated text-xs font-medium shadow-xl whitespace-nowrap animate-backdrop">
          Press back again to exit
        </div>
      )}
    </div>
  );
};

export default function LiteApp() {
  const isNativeAndroid = isNativeCapacitorApp();
  return (
    <AppPreferencesProvider>
      <AppUpdaterProvider selfRole="mobile" disabled={!isNativeAndroid}>
        <LiteAppInner />
      </AppUpdaterProvider>
    </AppPreferencesProvider>
  );
}
