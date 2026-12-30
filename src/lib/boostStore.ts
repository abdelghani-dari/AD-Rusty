import { useSyncExternalStore } from 'react';
import { getAndroidNativeBridge } from './nativePermissions';

export type BoostCategoryId =
  | 'browser_cache'
  | 'app_cache'
  | 'temp_files'
  | 'system_junk'
  | 'ram_network';

export type BoostPhase = 'idle' | 'scanning' | 'ready' | 'boosting' | 'done';
export type BoostRowStatus = 'idle' | 'ready' | 'cleaning' | 'done';

export interface BoostCategoryItem {
  id: BoostCategoryId;
  title: string;
  description: string;
  bytes: number;
  files: number;
  enabled: boolean;
  status: BoostRowStatus;
  freedBytes: number;
  removedFiles: number;
  note?: string;
  isSpeedBoost?: boolean;
}

export interface BoostTelemetry {
  engineLabel: string;
  engineType: 'windows-desktop' | 'android-native' | 'web-browser';
  ramPercent: number;
  ramUsedMb: number;
  ramTotalMb: number;
  ramEstimated: boolean;
  storageTotalBytes: number;
  storageFreeBytes: number;
  storageLabel: string;
  cpuPercent?: number;
}

export interface BoostSummary {
  freedBytes: number;
  removedFiles: number;
  ramFreedMb: number;
  ramBeforePercent: number;
  ramAfterPercent: number;
  dnsFlushed: boolean;
  boostedAt: number;
}

export interface BoostStoreSnapshot {
  initialized: boolean;
  busy: boolean;
  phase: BoostPhase;
  ringProgress: number;
  stageLabel: string;
  liveFreedBytes: number;
  categories: BoostCategoryItem[];
  telemetry: BoostTelemetry | null;
  summary: BoostSummary | null;
  unreadDot: boolean;
}

let state: BoostStoreSnapshot = {
  initialized: false,
  busy: false,
  phase: 'idle',
  ringProgress: 18,
  stageLabel: 'Scanning caches & memory...',
  liveFreedBytes: 0,
  categories: [],
  telemetry: null,
  summary: null,
  unreadDot: false,
};

let viewVisible = false;
const listeners = new Set<() => void>();

function emitChange() {
  listeners.forEach((fn) => fn());
}

export function getBoostStoreSnapshot(): BoostStoreSnapshot {
  return state;
}

export function patchBoostStore(
  updater:
    | Partial<BoostStoreSnapshot>
    | ((prev: BoostStoreSnapshot) => Partial<BoostStoreSnapshot>)
): void {
  const patch = typeof updater === 'function' ? updater(state) : updater;
  state = { ...state, ...patch };
  emitChange();
}

export function setBoostViewVisible(visible: boolean): void {
  viewVisible = visible;
  if (visible && state.unreadDot) {
    state = { ...state, unreadDot: false };
    emitChange();
  }
}

export function isBoostViewVisible(): boolean {
  return viewVisible;
}

export function subscribeBoostStore(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useBoostStore(): BoostStoreSnapshot {
  return useSyncExternalStore(subscribeBoostStore, getBoostStoreSnapshot, getBoostStoreSnapshot);
}

export function useBoostUnreadDot(): boolean {
  return useSyncExternalStore(
    subscribeBoostStore,
    () => state.unreadDot,
    () => false
  );
}

/**
 * Completion alert router:
 * - Outside the app (unfocused / hidden): triggers Dynamic Island (desktop) or native notification (Android).
 * - Inside the app on another tab: NO popup/toast — only lights up the subtle dot badge on Boost & Clean.
 */
export function notifyBoostCompleted(opts: {
  title: string;
  subtitle: string;
  isNativeDesktop: boolean;
  isAndroidNative: boolean;
}): void {
  const outsideApp =
    typeof document !== 'undefined' && (document.hidden || !document.hasFocus());

  if (!viewVisible) {
    state = { ...state, unreadDot: true };
    emitChange();
  }

  if (!outsideApp) {
    return;
  }

  if (opts.isNativeDesktop) {
    let useIsland = true;
    try {
      const rawPrefs = localStorage.getItem('ad_rusty_prefs_v2');
      if (rawPrefs) {
        const parsed = JSON.parse(rawPrefs) as { dynamicIslandEnabled?: boolean };
        if (typeof parsed.dynamicIslandEnabled === 'boolean') {
          useIsland = parsed.dynamicIslandEnabled;
        }
      }
    } catch {
      // Default to Dynamic Island
    }
    void fetch('/api/window/prompt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'open',
        kind: 'boost',
        style: useIsland ? 'island' : 'toast',
        title: opts.title,
        subtitle: opts.subtitle,
      }),
    }).catch(() => {});
    return;
  }

  if (opts.isAndroidNative) {
    try {
      getAndroidNativeBridge()?.showMessageNotification?.(opts.title, opts.subtitle, 1);
    } catch {
      // Ignore
    }
  }
}
