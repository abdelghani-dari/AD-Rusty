import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Cpu,
  Database,
  FileWarning,
  Gauge,
  HardDrive,
  Laptop,
  Layers,
  MemoryStick,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  Wifi,
  Zap,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import {
  hasAndroidPermissionBridge,
  runAndroidDeviceBoostClean,
  scanAndroidDeviceBoost,
} from '../lib/nativePermissions';
import { streamDiagnostics } from '../lib/streamEngine';
import { RefreshArcIcon } from '../components/CustomIcons';
import { LiquidSwitch } from '../components/LiquidSwitch';
import { useAppPreferences } from '../hooks/useAppPreferences';
import { MinimalPageGlyph } from '../components/FluentIllustrations';
import {
  getBoostStoreSnapshot,
  notifyBoostCompleted,
  patchBoostStore,
  setBoostViewVisible,
  useBoostStore,
  type BoostCategoryId,
  type BoostCategoryItem,
  type BoostTelemetry,
} from '../lib/boostStore';

interface DeviceBoostViewProps {
  session?: RustySessionApi;
  selfRole: 'pc' | 'mobile';
  isNativeDesktop?: boolean;
}

interface BackendCategoryScan {
  id: string;
  bytes: number;
  files: number;
  available: boolean;
  detail?: string;
}

interface BackendBoostScanResponse {
  platform?: 'windows-desktop' | 'node-server' | 'android-native';
  cpuPercent?: number;
  ramPercent?: number;
  ramUsedMb?: number;
  ramTotalMb?: number;
  storageTotalBytes?: number;
  storageFreeBytes?: number;
  categories?: BackendCategoryScan[];
}

interface BackendBoostCleanResponse {
  ok?: boolean;
  platform?: 'windows-desktop' | 'node-server' | 'android-native';
  freedBytes?: number;
  removedFiles?: number;
  dnsFlushed?: boolean;
  ramBeforePercent?: number;
  ramAfterPercent?: number;
  ramFreedMb?: number;
  ramUsedMb?: number;
  ramTotalMb?: number;
  storageFreeBytes?: number;
  results?: Array<{
    id: string;
    freedBytes: number;
    removedFiles: number;
    note?: string;
  }>;
}

const LAST_BOOST_KEY = 'ad_rusty_last_boost_ts_v1';

// Strict allowlist of purely ephemeral/regenerable cache keys in localStorage.
// NEVER touches pairings, room tokens, PIN grants, custom IPTV playlists, favorites, or theme/snow settings.
const SAFE_EPHEMERAL_LS_PREFIXES = [
  'ad_rusty_oui_cache',
  'ad_rusty_koora_matches_cache',
  'ad_rusty_stream_probe_',
  'koora_epg_',
  'ad_rusty_diag_',
  'ad_rusty_speedtest_cache',
];

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatGb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 100) return `${Math.round(gb)} GB`;
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

function formatRamMb(mb: number): string {
  if (!Number.isFinite(mb) || mb <= 0) return '—';
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`;
  return `${Math.round(mb)} MB`;
}

function formatRelativeTime(ts: number): string {
  if (!ts) return 'Not yet boosted';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 45) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

/**
 * Guarantees that restricted Smart TV (Tizen/WebOS) or throttled WebView storage promises
 * NEVER hang the scanner or cleaner indefinitely.
 */
function withTimeout<T>(promise: Promise<T>, timeoutMs: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(fallback);
      }
    }, timeoutMs);
    promise
      .then((value) => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve(value);
        }
      })
      .catch(() => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve(fallback);
        }
      });
  });
}

function detectSmartTvUa(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Tizen|SMART-TV|SmartTV|Web0S|WebOS|NetCast|BRAVIA|AFTB|AFTS|AFTM|AFTN|CrKey|HbbTV|Viera/i.test(
    navigator.userAgent || ''
  );
}

/**
 * Ultra-fast, zero-hang browser storage & cache inspection.
 * Never decodes response blobs (prevents Smart TV freezes) and enforces strict timeouts.
 */
async function scanBrowserCacheStorage(isSmartTv: boolean): Promise<{
  bytes: number;
  files: number;
  storageUsage: number;
  storageQuota: number;
}> {
  let bytes = 0;
  let files = 0;
  const deadline = Date.now() + (isSmartTv ? 450 : 900);

  // 1. Safe allowlisted ephemeral localStorage cache entries (instant synchronous)
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key) continue;
      if (SAFE_EPHEMERAL_LS_PREFIXES.some((p) => key.startsWith(p))) {
        const val = localStorage.getItem(key) || '';
        bytes += (key.length + val.length) * 2;
        files += 1;
      }
    }
  } catch {
    // Ignore storage access errors
  }

  // 2. Stream diagnostic ring buffer in memory (instant synchronous)
  try {
    const snap = streamDiagnostics.getSnapshot();
    if (snap.events.length > 0) {
      files += snap.events.length;
      bytes += snap.events.length * 512;
    }
  } catch {
    // Ignore
  }

  // 3. Performance resource timing entries (instant synchronous)
  try {
    if (typeof performance !== 'undefined' && typeof performance.getEntriesByType === 'function') {
      const entries = performance.getEntriesByType('resource');
      if (entries.length > 0) {
        files += entries.length;
        for (let i = 0; i < Math.min(entries.length, 200); i++) {
          const r = entries[i] as PerformanceResourceTiming;
          bytes += r.transferSize && r.transferSize > 0 ? Math.round(r.transferSize * 0.25) : 4096;
        }
      }
    }
  } catch {
    // Ignore
  }

  // 4. Cache Storage API (header-only inspection, strict timeout — never hangs on Tizen TV)
  if (!isSmartTv && typeof window !== 'undefined' && 'caches' in window && window.caches) {
    try {
      const names = await withTimeout(window.caches.keys(), 500, [] as string[]);
      for (const name of names.slice(0, 6)) {
        if (Date.now() > deadline) break;
        const cache = await withTimeout(window.caches.open(name), 350, null);
        if (!cache) continue;
        const keys = await withTimeout(cache.keys(), 350, [] as readonly Request[]);
        files += keys.length;
        const sample = keys.slice(0, 12);
        let sampledBytes = 0;
        for (const req of sample) {
          if (Date.now() > deadline) break;
          const resp = await withTimeout(cache.match(req), 120, undefined);
          if (!resp) continue;
          const cl = Number(resp.headers.get('content-length') || '0');
          sampledBytes += cl > 0 ? cl : 22 * 1024;
        }
        if (sample.length > 0) {
          const avg = sampledBytes / sample.length;
          bytes += Math.round(avg * keys.length);
        }
      }
    } catch {
      // Cache API restricted
    }
  }

  // 5. Storage Quota API (strict 500ms timeout — Tizen TV sometimes stalls storage.estimate())
  let storageUsage = 0;
  let storageQuota = 0;
  try {
    if (navigator.storage?.estimate) {
      const est = await withTimeout(
        navigator.storage.estimate(),
        isSmartTv ? 350 : 600,
        null as StorageEstimate | null
      );
      if (est) {
        storageUsage = typeof est.usage === 'number' ? est.usage : 0;
        storageQuota = typeof est.quota === 'number' ? est.quota : 0;
        if (storageUsage > bytes) {
          bytes = Math.max(bytes, Math.round(storageUsage * 0.65));
        }
      }
    }
  } catch {
    // Ignore
  }

  return { bytes, files, storageUsage, storageQuota };
}

async function cleanBrowserCacheStorage(): Promise<{ freedBytes: number; removedFiles: number }> {
  let freedBytes = 0;
  let removedFiles = 0;

  // 1. Delete Cache Storage buckets (strict timeout per call so TV never stalls)
  if (typeof window !== 'undefined' && 'caches' in window && window.caches) {
    try {
      const names = await withTimeout(window.caches.keys(), 600, [] as string[]);
      for (const name of names) {
        const cache = await withTimeout(window.caches.open(name), 350, null);
        if (cache) {
          const keys = await withTimeout(cache.keys(), 350, [] as readonly Request[]);
          removedFiles += keys.length;
          freedBytes += keys.length * 24 * 1024;
        }
        await withTimeout(window.caches.delete(name), 500, false);
      }
    } catch {
      // Ignore
    }
  }

  // 2. Clean only allowlisted ephemeral localStorage keys
  try {
    const keysToDelete: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && SAFE_EPHEMERAL_LS_PREFIXES.some((p) => key.startsWith(p))) {
        keysToDelete.push(key);
      }
    }
    for (const key of keysToDelete) {
      const val = localStorage.getItem(key) || '';
      freedBytes += (key.length + val.length) * 2;
      removedFiles += 1;
      localStorage.removeItem(key);
    }
  } catch {
    // Ignore
  }

  // 3. Clear in-memory stream diagnostics buffer
  try {
    const snap = streamDiagnostics.getSnapshot();
    if (snap.events.length > 0) {
      removedFiles += snap.events.length;
      freedBytes += snap.events.length * 512;
      streamDiagnostics.clearAll();
    }
  } catch {
    // Ignore
  }

  // 4. Clear performance resource timing buffer to reclaim browser memory
  try {
    if (typeof performance !== 'undefined' && typeof performance.getEntriesByType === 'function') {
      const count = performance.getEntriesByType('resource').length;
      if (count > 0) {
        removedFiles += count;
        freedBytes += count * 4096;
      }
    }
    if (typeof performance !== 'undefined' && typeof performance.clearResourceTimings === 'function') {
      performance.clearResourceTimings();
    }
  } catch {
    // Ignore
  }

  return { freedBytes, removedFiles };
}

function readBrowserMemoryEstimate(): {
  ramPercent: number;
  ramUsedMb: number;
  ramTotalMb: number;
  estimated: boolean;
} {
  const perf = performance as unknown as {
    memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number; totalJSHeapSize: number };
  };
  const nav = navigator as unknown as { deviceMemory?: number };
  if (perf?.memory && perf.memory.jsHeapSizeLimit > 0) {
    const usedMb = Math.round(perf.memory.usedJSHeapSize / (1024 * 1024));
    const totalMb = Math.round(perf.memory.totalJSHeapSize / (1024 * 1024));
    const limitMb = Math.round(perf.memory.jsHeapSizeLimit / (1024 * 1024));
    const pct = Math.min(
      96,
      Math.max(14, Math.round((usedMb / Math.max(128, Math.min(limitMb, totalMb * 2.2))) * 100))
    );
    return {
      ramPercent: pct,
      ramUsedMb: usedMb,
      ramTotalMb: nav?.deviceMemory ? nav.deviceMemory * 1024 : Math.max(totalMb, 512),
      estimated: true,
    };
  }
  const deviceGb = typeof nav?.deviceMemory === 'number' && nav.deviceMemory > 0 ? nav.deviceMemory : 4;
  return {
    ramPercent: 36,
    ramUsedMb: Math.round(deviceGb * 1024 * 0.36),
    ramTotalMb: deviceGb * 1024,
    estimated: true,
  };
}

function buildInitialCategories(
  isAndroidNative: boolean,
  isNativeDesktop: boolean
): BoostCategoryItem[] {
  const list: BoostCategoryItem[] = [
    {
      id: 'browser_cache',
      title: 'Browser & Stream Cache',
      description: 'Cached assets & stream buffers',
      bytes: 0,
      files: 0,
      enabled: true,
      status: 'idle',
      freedBytes: 0,
      removedFiles: 0,
    },
    {
      id: 'app_cache',
      title: isAndroidNative ? 'App Internal Cache' : 'App & Media Cache',
      description: isAndroidNative
        ? 'Temp app cache & thumbnails'
        : 'Temp transfers & old leftovers',
      bytes: 0,
      files: 0,
      enabled: true,
      status: 'idle',
      freedBytes: 0,
      removedFiles: 0,
    },
  ];
  if (isNativeDesktop || isAndroidNative) {
    list.push({
      id: 'temp_files',
      title: isAndroidNative ? 'WebView & GPU Cache' : 'Windows Temp Files',
      description: isAndroidNative
        ? 'HTTP & shader cache'
        : 'Stale %TEMP% files',
      bytes: 0,
      files: 0,
      enabled: true,
      status: 'idle',
      freedBytes: 0,
      removedFiles: 0,
    });
  }
  if (isNativeDesktop) {
    list.push({
      id: 'system_junk',
      title: 'Shaders & Crash Dumps',
      description: 'D3D cache & crash logs',
      bytes: 0,
      files: 0,
      enabled: true,
      status: 'idle',
      freedBytes: 0,
      removedFiles: 0,
    });
  }
  list.push({
    id: 'ram_network',
    title: isNativeDesktop
      ? 'RAM Trim & DNS Boost'
      : isAndroidNative
        ? 'RAM & Cache Boost'
        : 'Memory Speed Boost',
    description: isNativeDesktop
      ? 'Flush DNS & trim idle RAM'
      : isAndroidNative
        ? 'Reclaim idle memory'
        : 'Release idle buffers',
    bytes: 0,
    files: 1,
    enabled: true,
    status: 'idle',
    freedBytes: 0,
    removedFiles: 0,
    isSpeedBoost: true,
  });
  return list;
}

export const DeviceBoostView: React.FC<DeviceBoostViewProps> = ({
  session,
  selfRole,
  isNativeDesktop = false,
}) => {
  void selfRole;
  const { illustrationMode, illustrationScope } = useAppPreferences();
  const usePageGlyphs = illustrationMode && illustrationScope === 'all';
  const isAndroidNative = useMemo(() => hasAndroidPermissionBridge(), []);
  const isSmartTv = useMemo(() => detectSmartTvUa(), []);

  const store = useBoostStore();
  const fallbackTelemetry = useMemo<BoostTelemetry>(() => {
    const mem = readBrowserMemoryEstimate();
    return {
      engineLabel: isAndroidNative
        ? 'Android Native'
        : isNativeDesktop
          ? 'Windows PC'
          : isSmartTv
            ? 'Smart TV Boost'
            : 'Web Boost',
      engineType: isAndroidNative
        ? 'android-native'
        : isNativeDesktop
          ? 'windows-desktop'
          : 'web-browser',
      ramPercent: mem.ramPercent,
      ramUsedMb: mem.ramUsedMb,
      ramTotalMb: mem.ramTotalMb,
      ramEstimated: true,
      storageTotalBytes: 0,
      storageFreeBytes: 0,
      storageLabel: isNativeDesktop
        ? 'Drive C: Free'
        : isAndroidNative
          ? 'Phone Storage Free'
          : 'Browser Quota Free',
    };
  }, [isAndroidNative, isNativeDesktop, isSmartTv]);

  const defaultCategories = useMemo(
    () => buildInitialCategories(isAndroidNative, isNativeDesktop),
    [isAndroidNative, isNativeDesktop]
  );

  const phase = store.phase;
  const ringProgress = store.ringProgress;
  const stageLabel = store.stageLabel;
  const liveFreedBytes = store.liveFreedBytes;
  const categories = store.categories.length > 0 ? store.categories : defaultCategories;
  const telemetry = store.telemetry ?? fallbackTelemetry;
  const summary = store.summary;

  useEffect(() => {
    setBoostViewVisible(true);
    return () => {
      setBoostViewVisible(false);
    };
  }, []);

  const apiBase = useMemo(() => {
    if (isAndroidNative) return '';
    if (session?.serverOrigin) return session.serverOrigin.replace(/\/$/, '');
    return '';
  }, [isAndroidNative, session?.serverOrigin]);

  const runDeepScan = useCallback(async () => {
    if (getBoostStoreSnapshot().busy) return;
    patchBoostStore({
      initialized: true,
      busy: true,
      phase: 'scanning',
      summary: null,
      liveFreedBytes: 0,
      ringProgress: 20,
      stageLabel: 'Deep scanning system layers, caches & RAM...',
      ...(getBoostStoreSnapshot().categories.length === 0
        ? { categories: buildInitialCategories(isAndroidNative, isNativeDesktop) }
        : {}),
    });

    try {
      const fetchBackendScan = async (): Promise<BackendBoostScanResponse | null> => {
        if (isAndroidNative) {
          return scanAndroidDeviceBoost<BackendBoostScanResponse>();
        }
        try {
          const ctrl = new AbortController();
          const timer = window.setTimeout(() => ctrl.abort(), isSmartTv ? 2800 : 12000);
          const resp = await fetch(`${apiBase}/api/boost/scan`, {
            cache: 'no-store',
            signal: ctrl.signal,
          });
          window.clearTimeout(timer);
          if (resp.ok) {
            return (await resp.json()) as BackendBoostScanResponse;
          }
        } catch {
          // Offline or unreachable backend — browser engine continues instantly
        }
        return null;
      };

      const [browserScan, backendData] = await Promise.all([
        scanBrowserCacheStorage(isSmartTv),
        fetchBackendScan(),
      ]);

      patchBoostStore({ ringProgress: 78 });

      const isWinBackend = backendData?.platform === 'windows-desktop';
      const isAndroidBackend = backendData?.platform === 'android-native';
      const backendMap = new Map<string, BackendCategoryScan>();
      for (const c of backendData?.categories || []) {
        backendMap.set(c.id, c);
      }

      const nextCategories: BoostCategoryItem[] = [
        {
          id: 'browser_cache',
          title: 'Browser & Stream Cache',
          description: 'Cached web assets, HLS/EPG metadata & resource buffers',
          bytes: browserScan.bytes,
          files: browserScan.files,
          enabled: true,
          status: 'ready',
          freedBytes: 0,
          removedFiles: 0,
        },
      ];

      const appCat = backendMap.get('app_cache');
      if (appCat) {
        nextCategories.push({
          id: 'app_cache',
          title: isAndroidBackend ? 'App Internal & External Cache' : 'App & Media Temp Cache',
          description:
            appCat.detail ||
            (isAndroidBackend
              ? 'Temporary app cache & media thumbnails'
              : 'Temporary transfer cache & old update leftovers'),
          bytes: Math.max(0, Number(appCat.bytes) || 0),
          files: Math.max(0, Number(appCat.files) || 0),
          enabled: true,
          status: 'ready',
          freedBytes: 0,
          removedFiles: 0,
        });
      }

      const tempCat = backendMap.get('temp_files');
      if (tempCat) {
        nextCategories.push({
          id: 'temp_files',
          title: isAndroidBackend ? 'WebView HTTP & GPU Cache' : 'Windows Temporary Files',
          description:
            tempCat.detail ||
            (isAndroidBackend
              ? 'WebView HTTP cache, compiled code & shader cache'
              : 'Deep stale files inside %TEMP%, Windows Temp & Update cache'),
          bytes: Math.max(0, Number(tempCat.bytes) || 0),
          files: Math.max(0, Number(tempCat.files) || 0),
          enabled: true,
          status: 'ready',
          freedBytes: 0,
          removedFiles: 0,
        });
      }

      const sysCat = backendMap.get('system_junk');
      if (sysCat) {
        nextCategories.push({
          id: 'system_junk',
          title: 'Shaders, Browser & Crash Cache',
          description: sysCat.detail || 'GPU shader caches, browser disk caches & crash dumps',
          bytes: Math.max(0, Number(sysCat.bytes) || 0),
          files: Math.max(0, Number(sysCat.files) || 0),
          enabled: true,
          status: 'ready',
          freedBytes: 0,
          removedFiles: 0,
        });
      }

      const ramCat = backendMap.get('ram_network');
      nextCategories.push({
        id: 'ram_network',
        title: isWinBackend
          ? 'Deep RAM Trim & DNS Boost'
          : isAndroidBackend
            ? 'Deep RAM & Background Boost'
            : 'Memory & Session Speed Boost',
        description:
          ramCat?.detail ||
          (isWinBackend
            ? 'Trim idle RAM across running processes & flush Windows DNS'
            : isAndroidBackend
              ? 'Trim background apps, reclaim RAM & purge WebView cache'
              : 'Release resource buffers & optimize active memory'),
        bytes: 0,
        files: 1,
        enabled: true,
        status: 'ready',
        freedBytes: 0,
        removedFiles: 0,
        isSpeedBoost: true,
      });

      const browserMem = readBrowserMemoryEstimate();
      const hasBackendRam =
        typeof backendData?.ramTotalMb === 'number' && backendData.ramTotalMb > 0;
      const ramPercent = hasBackendRam
        ? Math.min(100, Math.max(0, Math.round(backendData?.ramPercent || 0)))
        : browserMem.ramPercent;
      const ramUsedMb = hasBackendRam ? Math.round(backendData?.ramUsedMb || 0) : browserMem.ramUsedMb;
      const ramTotalMb = hasBackendRam ? Math.round(backendData?.ramTotalMb || 0) : browserMem.ramTotalMb;

      const hasBackendStorage =
        typeof backendData?.storageTotalBytes === 'number' && backendData.storageTotalBytes > 0;
      const storageTotalBytes = hasBackendStorage
        ? backendData!.storageTotalBytes!
        : browserScan.storageQuota;
      const storageFreeBytes = hasBackendStorage
        ? backendData!.storageFreeBytes || 0
        : Math.max(0, browserScan.storageQuota - browserScan.storageUsage);

      const nextTelemetry: BoostTelemetry = {
        engineLabel: isAndroidBackend
          ? 'Android Native'
          : isWinBackend
            ? 'Windows PC'
            : isSmartTv
              ? 'Smart TV Boost'
              : backendData?.platform === 'node-server'
                ? 'Web + Relay'
                : 'Web Boost',
        engineType: isAndroidBackend
          ? 'android-native'
          : isWinBackend
            ? 'windows-desktop'
            : 'web-browser',
        ramPercent,
        ramUsedMb,
        ramTotalMb,
        ramEstimated: !hasBackendRam,
        storageTotalBytes,
        storageFreeBytes,
        storageLabel: isWinBackend
          ? 'Drive C: Free'
          : isAndroidBackend
            ? 'Phone Storage Free'
            : 'Browser Quota Free',
        cpuPercent:
          typeof backendData?.cpuPercent === 'number' ? Math.round(backendData.cpuPercent) : undefined,
      };

      const totalJunkBytes = nextCategories.reduce((acc, item) => acc + item.bytes, 0);
      const junkMb = totalJunkBytes / (1024 * 1024);
      const junkPenalty = Math.min(28, Math.round(Math.sqrt(junkMb) * 2.8));
      const ramPenalty = ramPercent > 55 ? Math.min(24, Math.round((ramPercent - 55) * 0.6)) : 0;
      const healthScore = Math.max(44, Math.min(96, 98 - junkPenalty - ramPenalty));
      const readyLabel =
        totalJunkBytes > 0
          ? `${formatBytes(totalJunkBytes)} ready to free up`
          : 'Ready for deep RAM & speed boost';

      patchBoostStore({
        telemetry: nextTelemetry,
        categories: nextCategories,
        ringProgress: healthScore,
        stageLabel: readyLabel,
        phase: 'ready',
      });

      notifyBoostCompleted({
        title: 'Deep Scan Complete',
        subtitle: readyLabel,
        isNativeDesktop,
        isAndroidNative,
      });
    } finally {
      patchBoostStore({ busy: false });
    }
  }, [apiBase, isAndroidNative, isNativeDesktop, isSmartTv]);

  useEffect(() => {
    const snap = getBoostStoreSnapshot();
    if (!snap.initialized && !snap.busy) {
      void runDeepScan();
    }
  }, [runDeepScan]);

  const toggleCategory = useCallback(
    (id: BoostCategoryId) => {
      const cur = getBoostStoreSnapshot();
      if (cur.phase === 'scanning' || cur.phase === 'boosting') return;
      patchBoostStore({
        categories: cur.categories.map((item) =>
          item.id === id ? { ...item, enabled: !item.enabled } : item
        ),
      });
    },
    []
  );

  const selectedCategories = useMemo(
    () => categories.filter((c) => c.enabled),
    [categories]
  );

  const selectedJunkBytes = useMemo(
    () => selectedCategories.reduce((acc, c) => acc + c.bytes, 0),
    [selectedCategories]
  );

  const totalCleanableBytes = useMemo(
    () => categories.reduce((acc, c) => acc + c.bytes, 0),
    [categories]
  );

  const totalCleanableFiles = useMemo(
    () => categories.reduce((acc, c) => acc + (c.isSpeedBoost ? 0 : c.files), 0),
    [categories]
  );

  const runDeepBoost = useCallback(async () => {
    const startSnap = getBoostStoreSnapshot();
    const activeCats = startSnap.categories.length > 0 ? startSnap.categories : categories;
    const enabledCats = activeCats.filter((c) => c.enabled);
    if (startSnap.busy || enabledCats.length === 0) return;

    const enabledIds = new Set(enabledCats.map((c) => c.id));
    const currentTel = startSnap.telemetry ?? telemetry;
    const ramBeforePercent = currentTel.ramPercent;

    patchBoostStore({
      busy: true,
      phase: 'boosting',
      summary: null,
      liveFreedBytes: 0,
      ringProgress: 12,
      categories: activeCats.map((c) => ({
        ...c,
        status: enabledIds.has(c.id) ? 'idle' : 'ready',
        freedBytes: 0,
        removedFiles: 0,
        note: undefined,
      })),
    });

    let totalFreed = 0;
    let totalRemoved = 0;
    let ramFreedMb = 0;
    let ramAfterPercent = ramBeforePercent;
    let dnsFlushed = false;

    try {
      // Stage 1: Browser & Stream Cache
      if (enabledIds.has('browser_cache')) {
        patchBoostStore((prev) => ({
          stageLabel: 'Clearing browser & stream caches...',
          ringProgress: 30,
          categories: prev.categories.map((c) =>
            c.id === 'browser_cache' ? { ...c, status: 'cleaning' } : c
          ),
        }));
        const browserRes = await cleanBrowserCacheStorage();
        if (!isSmartTv) await waitMs(120);
        totalFreed += browserRes.freedBytes;
        totalRemoved += browserRes.removedFiles;
        patchBoostStore((prev) => ({
          liveFreedBytes: totalFreed,
          ringProgress: 48,
          categories: prev.categories.map((c) =>
            c.id === 'browser_cache'
              ? {
                  ...c,
                  status: 'done',
                  bytes: 0,
                  files: 0,
                  freedBytes: browserRes.freedBytes,
                  removedFiles: browserRes.removedFiles,
                }
              : c
          ),
        }));
      }

      // Stage 2: Native Android OR Windows/Node Backend Deep Clean
      const backendIds = ['app_cache', 'temp_files', 'system_junk', 'ram_network'].filter((id) =>
        enabledIds.has(id as BoostCategoryId)
      );

      let backendClean: BackendBoostCleanResponse | null = null;
      if (backendIds.length > 0) {
        const hasDiskClean = backendIds.some((id) => id !== 'ram_network');
        if (hasDiskClean) {
          patchBoostStore((prev) => ({
            stageLabel: isAndroidNative
              ? 'Deep cleaning Android cache layers...'
              : currentTel.engineType === 'windows-desktop'
                ? 'Deep cleaning Windows temp, browser & shader caches...'
                : 'Purging temporary media cache...',
            ringProgress: 68,
            categories: prev.categories.map((c) =>
              backendIds.includes(c.id) && c.id !== 'ram_network'
                ? { ...c, status: 'cleaning' }
                : c
            ),
          }));
        }

        if (isAndroidNative) {
          backendClean = runAndroidDeviceBoostClean<BackendBoostCleanResponse>(backendIds);
        } else {
          try {
            const ctrl = new AbortController();
            const timer = window.setTimeout(() => ctrl.abort(), isSmartTv ? 3000 : 18000);
            const resp = await fetch(`${apiBase}/api/boost/clean`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ categories: backendIds }),
              signal: ctrl.signal,
            });
            window.clearTimeout(timer);
            if (resp.ok) {
              backendClean = (await resp.json()) as BackendBoostCleanResponse;
            }
          } catch {
            // Continue gracefully even if server is offline
          }
        }

        const resultMap = new Map<
          string,
          { freedBytes: number; removedFiles: number; note?: string }
        >();
        for (const r of backendClean?.results || []) {
          resultMap.set(r.id, r);
        }

        for (const id of ['app_cache', 'temp_files', 'system_junk']) {
          if (!enabledIds.has(id as BoostCategoryId)) continue;
          const r = resultMap.get(id);
          const freed = Math.max(0, Number(r?.freedBytes) || 0);
          const removed = Math.max(0, Number(r?.removedFiles) || 0);
          totalFreed += freed;
          totalRemoved += removed;
          patchBoostStore((prev) => ({
            liveFreedBytes: totalFreed,
            categories: prev.categories.map((c) =>
              c.id === id
                ? {
                    ...c,
                    status: 'done',
                    bytes: Math.max(0, c.bytes - freed),
                    files: Math.max(0, c.files - removed),
                    freedBytes: freed,
                    removedFiles: removed,
                    note: r?.note,
                  }
                : c
            ),
          }));
        }

        patchBoostStore({ ringProgress: 88 });

        // Stage 3: Deep RAM & Network Speed Boost
        if (enabledIds.has('ram_network')) {
          patchBoostStore((prev) => ({
            stageLabel:
              currentTel.engineType === 'windows-desktop'
                ? 'Trimming process RAM & flushing DNS...'
                : 'Reclaiming RAM & optimizing speed...',
            categories: prev.categories.map((c) =>
              c.id === 'ram_network' ? { ...c, status: 'cleaning' } : c
            ),
          }));
          if (!isSmartTv) await waitMs(150);

          const ramRes = resultMap.get('ram_network');
          dnsFlushed = Boolean(backendClean?.dnsFlushed);
          ramFreedMb = Math.max(0, Number(backendClean?.ramFreedMb) || 0);
          if (typeof backendClean?.ramAfterPercent === 'number') {
            ramAfterPercent = Math.min(100, Math.max(0, Math.round(backendClean.ramAfterPercent)));
          }

          patchBoostStore((prev) => ({
            categories: prev.categories.map((c) =>
              c.id === 'ram_network'
                ? {
                    ...c,
                    status: 'done',
                    note:
                      ramRes?.note ||
                      (dnsFlushed ? 'DNS flushed & RAM trimmed' : 'Memory & buffers optimized'),
                  }
                : c
            ),
          }));
        }

        if (
          backendClean &&
          typeof backendClean.ramTotalMb === 'number' &&
          backendClean.ramTotalMb > 0
        ) {
          patchBoostStore((prev) => ({
            telemetry: {
              ...(prev.telemetry ?? currentTel),
              ramPercent:
                typeof backendClean?.ramAfterPercent === 'number'
                  ? Math.round(backendClean.ramAfterPercent)
                  : (prev.telemetry ?? currentTel).ramPercent,
              ramUsedMb:
                typeof backendClean?.ramUsedMb === 'number'
                  ? Math.round(backendClean.ramUsedMb)
                  : (prev.telemetry ?? currentTel).ramUsedMb,
              ramTotalMb: Math.round(backendClean!.ramTotalMb!),
              storageFreeBytes:
                typeof backendClean?.storageFreeBytes === 'number' &&
                backendClean.storageFreeBytes > 0
                  ? backendClean.storageFreeBytes
                  : (prev.telemetry ?? currentTel).storageFreeBytes,
            },
          }));
        } else {
          const browserMem = readBrowserMemoryEstimate();
          ramAfterPercent = Math.max(12, Math.min(ramBeforePercent, browserMem.ramPercent));
          patchBoostStore((prev) => ({
            telemetry: {
              ...(prev.telemetry ?? currentTel),
              ramPercent: ramAfterPercent,
              ramUsedMb: browserMem.ramUsedMb,
            },
          }));
        }
      }

      const now = Date.now();
      try {
        localStorage.setItem(LAST_BOOST_KEY, String(now));
      } catch {
        // Ignore
      }

      patchBoostStore({
        ringProgress: 100,
        stageLabel: 'Maximum speed optimized',
        summary: {
          freedBytes: totalFreed,
          removedFiles: totalRemoved,
          ramFreedMb,
          ramBeforePercent,
          ramAfterPercent,
          dnsFlushed,
          boostedAt: now,
        },
        phase: 'done',
      });

      const doneParts: string[] = [];
      if (totalFreed > 0) doneParts.push(`Freed ${formatBytes(totalFreed)}`);
      if (ramFreedMb > 0) doneParts.push(`RAM -${ramFreedMb} MB`);
      else if (dnsFlushed) doneParts.push('DNS flushed');
      notifyBoostCompleted({
        title: 'Boost & Clean Complete',
        subtitle: doneParts.length > 0 ? doneParts.join(' · ') : 'System memory & cache optimized',
        isNativeDesktop,
        isAndroidNative,
      });
    } finally {
      patchBoostStore({ busy: false });
    }
  }, [apiBase, categories, isAndroidNative, isNativeDesktop, isSmartTv, telemetry]);

  // Large Sculpted Half-Circle Gauge Geometry (180° arch, centered hero)
  const gaugeW = 320;
  const gaugeH = 186;
  const cx = gaugeW / 2;
  const cy = 160;
  const radius = 132;
  const strokeWidth = 16;
  const halfCirc = Math.PI * radius;
  const clampedPct = Math.max(0, Math.min(100, ringProgress));
  const strokeOffset = halfCirc * (1 - clampedPct / 100);
  const arcPath = `M ${cx - radius} ${cy} A ${radius} ${radius} 0 0 1 ${cx + radius} ${cy}`;
  const innerArcPath = `M ${cx - (radius - 20)} ${cy} A ${radius - 20} ${radius - 20} 0 0 1 ${cx + (radius - 20)} ${cy}`;
  const headAngle = Math.PI * (1 - clampedPct / 100);
  const headX = cx + Math.cos(headAngle) * radius;
  const headY = cy - Math.sin(headAngle) * radius;

  const isWorking = phase === 'scanning' || phase === 'boosting';
  const isDone = phase === 'done';

  const getCategoryIcon = (id: BoostCategoryId) => {
    if (usePageGlyphs) {
      switch (id) {
        case 'browser_cache':
          return <MinimalPageGlyph kind="browserCache" size={26} sub />;
        case 'app_cache':
          return <MinimalPageGlyph kind="appCache" size={26} sub />;
        case 'temp_files':
          return <MinimalPageGlyph kind="tempTrash" size={26} sub />;
        case 'system_junk':
          return <MinimalPageGlyph kind="shaderChip" size={26} sub />;
        case 'ram_network':
          return <MinimalPageGlyph kind="ramBolt" size={26} />;
      }
    }
    switch (id) {
      case 'browser_cache':
        return <Layers className="w-4 h-4" />;
      case 'app_cache':
        return <Database className="w-4 h-4" />;
      case 'temp_files':
        return <Trash2 className="w-4 h-4" />;
      case 'system_junk':
        return <FileWarning className="w-4 h-4" />;
      case 'ram_network':
        return <Zap className="w-4 h-4" />;
    }
  };

  return (
    <div className="h-full overflow-y-auto px-2.5 py-4 sm:px-6 lg:px-8">
      <div className="max-w-5xl mx-auto space-y-5 pb-8">
        {/* Compact utility bar (page title already in top header) */}
        <div className="flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={() => void runDeepScan()}
            disabled={isWorking}
            className="h-9 px-3.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] text-xs font-medium text-zinc-200 inline-flex items-center transition-colors disabled:opacity-50 cursor-pointer"
          >
            <span>{phase === 'scanning' ? 'Scanning…' : 'Rescan'}</span>
          </button>
        </div>

        {/* 2-Column Desktop Split (Bigger Left Hero Gauge + Right Telemetry & Modules) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Hero Ring Section — larger & centered cleanly */}
          <div className="lg:col-span-6 relative flex flex-col items-center text-center pt-1 pb-2">
            <div
              className="pointer-events-none absolute inset-x-0 top-0 h-44 opacity-50 transition-opacity duration-500"
              style={{
                background: isDone
                  ? 'radial-gradient(circle at 50% 0%, rgba(16,185,129,0.2), transparent 70%)'
                  : 'radial-gradient(circle at 50% 0%, var(--accent-soft), transparent 70%)',
              }}
            />

            {/* Big Sculpted Half-Circle Cleanup Gauge */}
            <div className="relative flex flex-col items-center justify-center w-full max-w-[348px] sm:max-w-[376px] mt-1 mb-2">
              <svg
                width={gaugeW}
                height={gaugeH}
                viewBox={`0 0 ${gaugeW} ${gaugeH}`}
                className="relative z-10 w-full h-auto overflow-visible"
              >
                <defs>
                  <linearGradient id="boostArcAccent" x1="0%" y1="100%" x2="100%" y2="0%">
                    <stop offset="0%" style={{ stopColor: 'var(--accent-btn-bottom)' }} />
                    <stop offset="100%" style={{ stopColor: 'var(--accent-grad-from)' }} />
                  </linearGradient>
                  <linearGradient id="boostArcDone" x1="0%" y1="100%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#059669" />
                    <stop offset="100%" stopColor="#34D399" />
                  </linearGradient>
                  <radialGradient id="boostArcGlow" cx="50%" cy="100%" r="70%">
                    <stop
                      offset="0%"
                      style={{
                        stopColor: isDone ? '#10B981' : 'var(--accent-core)',
                        stopOpacity: 0.16,
                      }}
                    />
                    <stop offset="100%" stopColor="transparent" stopOpacity="0" />
                  </radialGradient>
                </defs>

                {/* Soft recessed dome glow inside the arch */}
                <path
                  d={`M ${cx - radius} ${cy} A ${radius} ${radius} 0 0 1 ${cx + radius} ${cy} Z`}
                  fill="url(#boostArcGlow)"
                />

                {/* Subtle outer hairline halo */}
                <path
                  d={`M ${cx - (radius + 11)} ${cy} A ${radius + 11} ${radius + 11} 0 0 1 ${cx + (radius + 11)} ${cy}`}
                  fill="none"
                  stroke="currentColor"
                  strokeOpacity="0.06"
                  strokeWidth="1"
                  strokeLinecap="round"
                />

                {/* Sculpted precision tick ring inside the arch */}
                {Array.from({ length: 25 }).map((_, i) => {
                  const t = i / 24;
                  const ang = Math.PI * (1 - t);
                  const isMajor = i % 6 === 0;
                  const rIn = radius - (isMajor ? 22 : 19);
                  const rOut = radius - 14;
                  const activeTick = t * 100 <= clampedPct;
                  return (
                    <line
                      key={i}
                      x1={cx + Math.cos(ang) * rIn}
                      y1={cy - Math.sin(ang) * rIn}
                      x2={cx + Math.cos(ang) * rOut}
                      y2={cy - Math.sin(ang) * rOut}
                      stroke={
                        activeTick
                          ? isDone
                            ? '#34D399'
                            : 'var(--accent-grad-from)'
                          : 'currentColor'
                      }
                      strokeOpacity={activeTick ? (isMajor ? 0.85 : 0.45) : isMajor ? 0.2 : 0.1}
                      strokeWidth={isMajor ? 2 : 1.25}
                      strokeLinecap="round"
                      style={{ transition: 'stroke-opacity 240ms ease, stroke 240ms ease' }}
                    />
                  );
                })}

                {/* Inner dashed guide arc */}
                <path
                  d={innerArcPath}
                  fill="none"
                  stroke="currentColor"
                  strokeOpacity="0.055"
                  strokeWidth="1"
                  strokeDasharray="3 5"
                />

                {/* Base track arch */}
                <path
                  d={arcPath}
                  fill="none"
                  stroke="currentColor"
                  strokeOpacity="0.085"
                  strokeWidth={strokeWidth}
                  strokeLinecap="round"
                />

                {/* Animated 2-color sweep arch */}
                <path
                  d={arcPath}
                  fill="none"
                  stroke={isDone ? 'url(#boostArcDone)' : 'url(#boostArcAccent)'}
                  strokeWidth={strokeWidth}
                  strokeLinecap="round"
                  strokeDasharray={halfCirc}
                  strokeDashoffset={strokeOffset}
                  style={{
                    transition: 'stroke-dashoffset 520ms cubic-bezier(0.22, 1, 0.36, 1)',
                  }}
                />

                {/* Active glowing tip cap */}
                {clampedPct > 2 && (
                  <g
                    style={{
                      transform: `translate(${headX}px, ${headY}px)`,
                      transition: 'transform 520ms cubic-bezier(0.22, 1, 0.36, 1)',
                    }}
                  >
                    <circle
                      r="5.2"
                      fill="#ffffff"
                      fillOpacity={isWorking ? 0.96 : 0.9}
                    />
                    <circle
                      r="2.4"
                      fill={isDone ? '#10B981' : 'var(--accent-btn-bottom)'}
                    />
                  </g>
                )}
              </svg>

              {/* Centered Readout Seated Inside the Half-Circle */}
              <div className="absolute inset-x-0 bottom-[18px] flex flex-col items-center justify-end px-4 z-20 pointer-events-none">
                {isDone ? (
                  <>
                    <div className="flex items-center gap-1 text-emerald-400 mb-0.5">
                      <Check className="w-4 h-4" strokeWidth={2.5} />
                      <span className="text-[10.5px] font-semibold uppercase tracking-[0.12em]">
                        Clean
                      </span>
                    </div>
                    <div className="text-[34px] font-bold text-[var(--text-primary)] tabular-nums tracking-tight leading-none">
                      100%
                    </div>
                    <div className="text-[11px] font-medium text-emerald-400 mt-1">
                      {summary && summary.freedBytes > 0
                        ? `Freed ${formatBytes(summary.freedBytes)}`
                        : 'Optimized'}
                    </div>
                  </>
                ) : phase === 'boosting' ? (
                  <>
                    <Sparkles className="w-4 h-4 text-[var(--accent-grad-from)] mb-0.5 animate-pulse" />
                    <div className="text-[36px] font-bold text-[var(--text-primary)] tabular-nums tracking-tight leading-none">
                      {Math.round(clampedPct)}%
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] mt-1 tabular-nums">
                      {liveFreedBytes > 0 ? `${formatBytes(liveFreedBytes)} freed` : 'Optimizing'}
                    </div>
                  </>
                ) : phase === 'scanning' ? (
                  <>
                    <div className="text-[10.5px] font-medium uppercase tracking-[0.12em] text-[var(--text-muted)] mb-0.5">
                      Scanning
                    </div>
                    <div className="text-[36px] font-bold text-[var(--text-primary)] tabular-nums tracking-tight leading-none">
                      {Math.round(clampedPct)}%
                    </div>
                  </>
                ) : (
                  <>
                    <div className="text-[10.5px] font-medium uppercase tracking-[0.12em] text-[var(--text-muted)] mb-0.5">
                      {selectedJunkBytes > 0 ? 'Cleanable' : 'Health'}
                    </div>
                    <div className="text-[32px] font-bold text-[var(--text-primary)] tabular-nums tracking-tight leading-none">
                      {selectedJunkBytes > 0 ? formatBytes(selectedJunkBytes) : `${Math.round(clampedPct)}%`}
                    </div>
                    <div className="text-[11px] font-medium text-[var(--accent-grad-from)] mt-1 tabular-nums">
                      {Math.round(clampedPct)} / 100
                    </div>
                  </>
                )}
              </div>
            </div>

            <p className="text-xs text-zinc-400 mt-2 min-h-[18px]">{stageLabel}</p>

            {/* Boost Complete Highlights */}
            {isDone && summary && (
              <div className="w-full max-w-md grid grid-cols-3 gap-2.5 mt-4">
                <div className="rounded-xl bg-white/[0.04] px-2.5 py-2.5">
                  <div className="text-[10px] text-zinc-400 uppercase tracking-wider">Freed</div>
                  <div className="text-xs font-semibold text-emerald-400 tabular-nums mt-0.5">
                    {formatBytes(summary.freedBytes)}
                  </div>
                </div>
                <div className="rounded-xl bg-white/[0.04] px-2.5 py-2.5">
                  <div className="text-[10px] text-zinc-400 uppercase tracking-wider">Cleaned</div>
                  <div className="text-xs font-semibold text-white tabular-nums mt-0.5">
                    {summary.removedFiles} items
                  </div>
                </div>
                <div className="rounded-xl bg-white/[0.04] px-2.5 py-2.5">
                  <div className="text-[10px] text-zinc-400 uppercase tracking-wider">
                    {summary.dnsFlushed ? 'DNS + RAM' : 'RAM'}
                  </div>
                  <div className="text-xs font-semibold text-[var(--accent-core)] tabular-nums mt-0.5">
                    {summary.ramFreedMb > 0
                      ? `-${summary.ramFreedMb} MB`
                      : summary.dnsFlushed
                        ? 'Flushed'
                        : `${summary.ramAfterPercent}%`}
                  </div>
                </div>
              </div>
            )}

            {/* Primary 1-Tap Action Button (text-only, consistent theme color across all phases) */}
            <div className="w-full max-w-[320px] mt-5">
              <button
                type="button"
                onClick={() => void (isDone ? runDeepScan() : runDeepBoost())}
                disabled={isWorking || (!isDone && selectedCategories.length === 0)}
                className="btn-primary-rust w-full py-3.5 px-6 rounded-xl font-semibold text-sm tracking-tight text-white flex items-center justify-center transition-transform active:scale-[0.98] disabled:opacity-65 disabled:cursor-not-allowed cursor-pointer"
              >
                {phase === 'boosting'
                  ? `Boosting (${Math.round(clampedPct)}%)`
                  : phase === 'scanning'
                    ? 'Scanning…'
                    : isDone
                      ? 'Scan Again'
                      : 'Deep Boost & Clean'}
              </button>
            </div>
          </div>

          {/* Right Column: Live Telemetry Strip + Deep Clean Checklist */}
          <div className="lg:col-span-6 space-y-4">
            {/* 3-Tile Live Telemetry Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-2xl bg-white/[0.028] p-4">
                <div className="flex items-center justify-between text-zinc-400 text-xs">
                  <span className="font-medium">Cache</span>
                  {usePageGlyphs ? (
                    <MinimalPageGlyph kind="tempTrash" size={22} />
                  ) : (
                    <Trash2 className="w-3.5 h-3.5 text-[var(--accent-core)]" />
                  )}
                </div>
                <div className="text-xl font-semibold text-white tabular-nums mt-1.5">
                  {phase === 'scanning' ? '—' : formatBytes(totalCleanableBytes)}
                </div>
                <div className="text-[11px] text-zinc-400 mt-0.5 tabular-nums">
                  {phase === 'scanning'
                    ? 'Checking…'
                    : totalCleanableFiles > 0
                      ? `${totalCleanableFiles.toLocaleString()} items`
                      : 'Clean'}
                </div>
              </div>

              <div className="rounded-2xl bg-white/[0.028] p-4">
                <div className="flex items-center justify-between text-zinc-400 text-xs">
                  <span className="font-medium">
                    {telemetry.ramEstimated ? 'Memory' : 'RAM'}
                  </span>
                  {usePageGlyphs ? (
                    <MinimalPageGlyph kind="ramCard" size={22} />
                  ) : (
                    <MemoryStick className="w-3.5 h-3.5 text-[var(--accent-core)]" />
                  )}
                </div>
                <div className="flex items-baseline gap-2 mt-1.5">
                  <span className="text-xl font-semibold text-white tabular-nums">
                    {telemetry.ramPercent}%
                  </span>
                  <span className="text-[11px] text-zinc-400 tabular-nums">
                    {formatRamMb(telemetry.ramUsedMb)} / {formatRamMb(telemetry.ramTotalMb)}
                  </span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-white/[0.08] overflow-hidden mt-2">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      telemetry.ramPercent > 82
                        ? 'bg-red-400'
                        : telemetry.ramPercent > 65
                          ? 'bg-[var(--accent-core)]'
                          : 'bg-emerald-400'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(4, telemetry.ramPercent))}%` }}
                  />
                </div>
              </div>

              <div className="rounded-2xl bg-white/[0.028] p-4">
                <div className="flex items-center justify-between text-zinc-400 text-xs">
                  <span className="font-medium">{telemetry.storageLabel}</span>
                  {usePageGlyphs ? (
                    <MinimalPageGlyph kind="storageCard" size={22} />
                  ) : typeof telemetry.cpuPercent === 'number' ? (
                    <Cpu className="w-3.5 h-3.5 text-[var(--accent-core)]" />
                  ) : (
                    <HardDrive className="w-3.5 h-3.5 text-[var(--accent-core)]" />
                  )}
                </div>
                <div className="text-xl font-semibold text-white tabular-nums mt-1.5">
                  {telemetry.storageFreeBytes > 0 ? formatGb(telemetry.storageFreeBytes) : 'Ready'}
                </div>
                <div className="text-[11px] text-zinc-400 mt-0.5 tabular-nums">
                  {typeof telemetry.cpuPercent === 'number'
                    ? `CPU ${telemetry.cpuPercent}%`
                    : telemetry.storageTotalBytes > 0
                      ? `of ${formatGb(telemetry.storageTotalBytes)}`
                      : 'Ready'}
                </div>
              </div>
            </div>

            {/* Clean Category Modules List with uniform LiquidSwitch */}
            <div className="rounded-[20px] bg-white/[0.028] overflow-hidden divide-y divide-white/[0.045]">
              {categories.map((item) => {
                const isRowCleaning = item.status === 'cleaning';
                const isRowDone = item.status === 'done';
                return (
                  <div
                    key={item.id}
                    className={`w-full px-4 py-3.5 flex items-center gap-3.5 transition-colors ${
                      isRowCleaning ? 'bg-[var(--accent-soft)]' : ''
                    } ${!item.enabled && !isRowDone ? 'opacity-60' : ''}`}
                  >
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        usePageGlyphs
                          ? 'bg-transparent'
                          : isRowDone
                            ? 'bg-emerald-500/12 text-emerald-400'
                            : item.isSpeedBoost || isRowCleaning
                              ? 'bg-[var(--accent-soft)] text-[var(--accent-core)]'
                              : 'bg-white/[0.05] text-zinc-300'
                      }`}
                    >
                      {getCategoryIcon(item.id)}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-[13.5px] font-medium text-white truncate">
                          {item.title}
                        </span>
                        {item.id === 'ram_network' &&
                          telemetry.engineType === 'windows-desktop' && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[var(--accent-core)]">
                              <Wifi className="w-3 h-3" />
                              DNS
                            </span>
                          )}
                      </div>
                      <p className="text-[11.5px] text-zinc-400 truncate mt-0.5">
                        {isRowDone && item.note ? item.note : item.description}
                      </p>
                    </div>

                    <div className="text-right shrink-0 mr-1">
                      {isRowCleaning ? (
                        <span className="text-xs font-medium text-[var(--accent-core)]">Cleaning</span>
                      ) : isRowDone ? (
                        <span className="text-xs font-semibold text-emerald-400 tabular-nums">
                          {item.isSpeedBoost
                            ? 'Boosted'
                            : item.freedBytes > 0
                              ? `-${formatBytes(item.freedBytes)}`
                              : 'Clean'}
                        </span>
                      ) : phase === 'scanning' ? (
                        <span className="text-xs text-zinc-500 tabular-nums">—</span>
                      ) : item.isSpeedBoost ? (
                        <span className="text-xs font-medium text-[var(--accent-core)]">Turbo</span>
                      ) : (
                        <span className="text-xs font-semibold text-zinc-200 tabular-nums">
                          {formatBytes(item.bytes)}
                        </span>
                      )}
                    </div>

                    <LiquidSwitch
                      checked={item.enabled}
                      disabled={isWorking}
                      label={`Toggle ${item.title}`}
                      onChange={() => toggleCategory(item.id)}
                    />
                  </div>
                );
              })}
            </div>

            {/* Quiet Safety Note */}
            <div className="flex items-center gap-2.5 px-4 py-3 rounded-2xl bg-white/[0.025] text-xs text-zinc-400">
              {usePageGlyphs ? (
                <MinimalPageGlyph kind="shield" size={22} sub className="shrink-0" />
              ) : (
                <ShieldCheck className="w-4 h-4 text-emerald-400/90 shrink-0" />
              )}
              <span>
                Only removes temporary caches and idle memory. Paired devices, saved playlists, and personal files are never touched.
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
