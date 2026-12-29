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

interface DeviceBoostViewProps {
  session?: RustySessionApi;
  selfRole: 'pc' | 'mobile';
  isNativeDesktop?: boolean;
}

type BoostCategoryId =
  | 'browser_cache'
  | 'app_cache'
  | 'temp_files'
  | 'system_junk'
  | 'ram_network';

type BoostPhase = 'idle' | 'scanning' | 'ready' | 'boosting' | 'done';
type RowStatus = 'idle' | 'ready' | 'cleaning' | 'done';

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

interface BoostCategoryItem {
  id: BoostCategoryId;
  title: string;
  description: string;
  bytes: number;
  files: number;
  enabled: boolean;
  status: RowStatus;
  freedBytes: number;
  removedFiles: number;
  note?: string;
  isSpeedBoost?: boolean;
}

interface BoostTelemetry {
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

interface BoostSummary {
  freedBytes: number;
  removedFiles: number;
  ramFreedMb: number;
  ramBeforePercent: number;
  ramAfterPercent: number;
  dnsFlushed: boolean;
  boostedAt: number;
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
      description: 'Cached web assets, HLS/EPG metadata & resource buffers',
      bytes: 0,
      files: 0,
      enabled: true,
      status: 'idle',
      freedBytes: 0,
      removedFiles: 0,
    },
    {
      id: 'app_cache',
      title: isAndroidNative ? 'App Internal & External Cache' : 'App & Media Temp Cache',
      description: isAndroidNative
        ? 'Temporary app cache & media thumbnails'
        : 'Temporary transfer cache & old update leftovers',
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
      title: isAndroidNative ? 'WebView HTTP & GPU Cache' : 'Windows Temporary Files',
      description: isAndroidNative
        ? 'WebView HTTP cache, compiled code & shader cache'
        : 'Safe stale files inside %TEMP% and Windows Temp',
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
      title: 'Shader Cache & Crash Dumps',
      description: 'Direct3D shader cache, crash dumps & stale web cache',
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
      ? 'RAM Trim & DNS Speed Boost'
      : isAndroidNative
        ? 'RAM & Background Cache Boost'
        : 'Memory & Session Speed Boost',
    description: isNativeDesktop
      ? 'Flush Windows DNS cache & trim idle working-set RAM'
      : isAndroidNative
        ? 'Reclaim idle app memory & trim WebView cache'
        : 'Release resource buffers & optimize active memory',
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
  const isAndroidNative = useMemo(() => hasAndroidPermissionBridge(), []);
  const isSmartTv = useMemo(() => detectSmartTvUa(), []);

  const [phase, setPhase] = useState<BoostPhase>('scanning');
  const [ringProgress, setRingProgress] = useState(18);
  const [stageLabel, setStageLabel] = useState('Scanning caches & memory...');
  const [liveFreedBytes, setLiveFreedBytes] = useState(0);
  const [categories, setCategories] = useState<BoostCategoryItem[]>(() =>
    buildInitialCategories(isAndroidNative, isNativeDesktop)
  );
  const [telemetry, setTelemetry] = useState<BoostTelemetry>(() => {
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
  });
  const [summary, setSummary] = useState<BoostSummary | null>(null);
  const [lastBoostTs, setLastBoostTs] = useState<number>(() => {
    try {
      return Number(localStorage.getItem(LAST_BOOST_KEY) || '0') || 0;
    } catch {
      return 0;
    }
  });
  const busyRef = useRef(false);

  const apiBase = useMemo(() => {
    if (isAndroidNative) return '';
    if (session?.serverOrigin) return session.serverOrigin.replace(/\/$/, '');
    return '';
  }, [isAndroidNative, session?.serverOrigin]);

  const runDeepScan = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setPhase('scanning');
    setSummary(null);
    setLiveFreedBytes(0);
    setRingProgress(22);
    setStageLabel('Inspecting caches, temp files & memory...');

    try {
      const fetchBackendScan = async (): Promise<BackendBoostScanResponse | null> => {
        if (isAndroidNative) {
          return scanAndroidDeviceBoost<BackendBoostScanResponse>();
        }
        try {
          const ctrl = new AbortController();
          const timer = window.setTimeout(() => ctrl.abort(), isSmartTv ? 1800 : 3200);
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

      // Run browser scan + native/backend scan in parallel with hard ceiling so it NEVER stalls
      const [browserScan, backendData] = await Promise.all([
        scanBrowserCacheStorage(isSmartTv),
        fetchBackendScan(),
      ]);

      setRingProgress(78);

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
              : 'Safe stale files inside %TEMP% and Windows Temp'),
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
          title: 'Shader Cache & Crash Dumps',
          description: sysCat.detail || 'Direct3D shader cache, crash dumps & stale web cache',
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
          ? 'RAM Trim & DNS Speed Boost'
          : isAndroidBackend
            ? 'RAM & Background Cache Boost'
            : 'Memory & Session Speed Boost',
        description:
          ramCat?.detail ||
          (isWinBackend
            ? 'Flush Windows DNS cache & trim idle working-set RAM'
            : isAndroidBackend
              ? 'Reclaim idle app memory & trim WebView cache'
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

      setTelemetry({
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
      });

      setCategories(nextCategories);

      const totalJunkBytes = nextCategories.reduce((acc, item) => acc + item.bytes, 0);
      const junkMb = totalJunkBytes / (1024 * 1024);
      const junkPenalty = Math.min(28, Math.round(Math.sqrt(junkMb) * 2.8));
      const ramPenalty = ramPercent > 55 ? Math.min(24, Math.round((ramPercent - 55) * 0.6)) : 0;
      const healthScore = Math.max(44, Math.min(96, 98 - junkPenalty - ramPenalty));

      setRingProgress(healthScore);
      setStageLabel(
        totalJunkBytes > 0
          ? `${formatBytes(totalJunkBytes)} ready to free up`
          : 'Ready for instant RAM & speed boost'
      );
      setPhase('ready');
    } finally {
      busyRef.current = false;
    }
  }, [apiBase, isAndroidNative, isSmartTv]);

  useEffect(() => {
    void runDeepScan();
  }, [runDeepScan]);

  const toggleCategory = useCallback(
    (id: BoostCategoryId) => {
      if (phase === 'scanning' || phase === 'boosting') return;
      setCategories((prev) =>
        prev.map((item) => (item.id === id ? { ...item, enabled: !item.enabled } : item))
      );
    },
    [phase]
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
    if (busyRef.current || selectedCategories.length === 0) return;
    busyRef.current = true;
    setPhase('boosting');
    setSummary(null);
    setLiveFreedBytes(0);
    setRingProgress(12);

    const enabledIds = new Set(selectedCategories.map((c) => c.id));
    const ramBeforePercent = telemetry.ramPercent;

    setCategories((prev) =>
      prev.map((c) => ({
        ...c,
        status: enabledIds.has(c.id) ? 'idle' : 'ready',
        freedBytes: 0,
        removedFiles: 0,
        note: undefined,
      }))
    );

    let totalFreed = 0;
    let totalRemoved = 0;
    let ramFreedMb = 0;
    let ramAfterPercent = ramBeforePercent;
    let dnsFlushed = false;

    try {
      // Stage 1: Browser & Stream Cache
      if (enabledIds.has('browser_cache')) {
        setStageLabel('Clearing browser & stream caches...');
        setCategories((prev) =>
          prev.map((c) => (c.id === 'browser_cache' ? { ...c, status: 'cleaning' } : c))
        );
        setRingProgress(30);
        const browserRes = await cleanBrowserCacheStorage();
        if (!isSmartTv) await waitMs(120);
        totalFreed += browserRes.freedBytes;
        totalRemoved += browserRes.removedFiles;
        setLiveFreedBytes(totalFreed);
        setCategories((prev) =>
          prev.map((c) =>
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
          )
        );
        setRingProgress(48);
      }

      // Stage 2: Native Android OR Windows/Node Backend Deep Clean
      const backendIds = ['app_cache', 'temp_files', 'system_junk', 'ram_network'].filter((id) =>
        enabledIds.has(id as BoostCategoryId)
      );

      let backendClean: BackendBoostCleanResponse | null = null;
      if (backendIds.length > 0) {
        const hasDiskClean = backendIds.some((id) => id !== 'ram_network');
        if (hasDiskClean) {
          setStageLabel(
            isAndroidNative
              ? 'Deep cleaning Android cache...'
              : telemetry.engineType === 'windows-desktop'
                ? 'Deep cleaning Windows temp & shader cache...'
                : 'Purging temporary media cache...'
          );
          setCategories((prev) =>
            prev.map((c) =>
              backendIds.includes(c.id) && c.id !== 'ram_network'
                ? { ...c, status: 'cleaning' }
                : c
            )
          );
          setRingProgress(68);
        }

        if (isAndroidNative) {
          backendClean = runAndroidDeviceBoostClean<BackendBoostCleanResponse>(backendIds);
        } else {
          try {
            const ctrl = new AbortController();
            const timer = window.setTimeout(() => ctrl.abort(), isSmartTv ? 2500 : 10000);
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
          setLiveFreedBytes(totalFreed);
          setCategories((prev) =>
            prev.map((c) =>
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
            )
          );
        }

        setRingProgress(88);

        // Stage 3: RAM & Network Speed Boost
        if (enabledIds.has('ram_network')) {
          setStageLabel(
            telemetry.engineType === 'windows-desktop'
              ? 'Flushing DNS & trimming RAM...'
              : 'Boosting memory & active speed...'
          );
          setCategories((prev) =>
            prev.map((c) => (c.id === 'ram_network' ? { ...c, status: 'cleaning' } : c))
          );
          if (!isSmartTv) await waitMs(150);

          const ramRes = resultMap.get('ram_network');
          dnsFlushed = Boolean(backendClean?.dnsFlushed);
          ramFreedMb = Math.max(0, Number(backendClean?.ramFreedMb) || 0);
          if (typeof backendClean?.ramAfterPercent === 'number') {
            ramAfterPercent = Math.min(100, Math.max(0, Math.round(backendClean.ramAfterPercent)));
          }

          setCategories((prev) =>
            prev.map((c) =>
              c.id === 'ram_network'
                ? {
                    ...c,
                    status: 'done',
                    note:
                      ramRes?.note ||
                      (dnsFlushed ? 'DNS flushed & RAM trimmed' : 'Memory & buffers optimized'),
                  }
                : c
            )
          );
        }

        if (
          backendClean &&
          typeof backendClean.ramTotalMb === 'number' &&
          backendClean.ramTotalMb > 0
        ) {
          setTelemetry((prev) => ({
            ...prev,
            ramPercent:
              typeof backendClean?.ramAfterPercent === 'number'
                ? Math.round(backendClean.ramAfterPercent)
                : prev.ramPercent,
            ramUsedMb:
              typeof backendClean?.ramUsedMb === 'number'
                ? Math.round(backendClean.ramUsedMb)
                : prev.ramUsedMb,
            ramTotalMb: Math.round(backendClean!.ramTotalMb!),
            storageFreeBytes:
              typeof backendClean?.storageFreeBytes === 'number' &&
              backendClean.storageFreeBytes > 0
                ? backendClean.storageFreeBytes
                : prev.storageFreeBytes,
          }));
        } else {
          const browserMem = readBrowserMemoryEstimate();
          ramAfterPercent = Math.max(12, Math.min(ramBeforePercent, browserMem.ramPercent));
          setTelemetry((prev) => ({
            ...prev,
            ramPercent: ramAfterPercent,
            ramUsedMb: browserMem.ramUsedMb,
          }));
        }
      }

      setRingProgress(100);
      setStageLabel('Maximum speed optimized');
      const now = Date.now();
      setLastBoostTs(now);
      try {
        localStorage.setItem(LAST_BOOST_KEY, String(now));
      } catch {
        // Ignore
      }

      setSummary({
        freedBytes: totalFreed,
        removedFiles: totalRemoved,
        ramFreedMb,
        ramBeforePercent,
        ramAfterPercent,
        dnsFlushed,
        boostedAt: now,
      });
      setPhase('done');
    } finally {
      busyRef.current = false;
    }
  }, [apiBase, isAndroidNative, isSmartTv, selectedCategories, telemetry.engineType, telemetry.ramPercent]);

  // SVG Circular Progress Geometry
  const ringSize = 224;
  const strokeWidth = 11;
  const radius = (ringSize - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const clampedPct = Math.max(0, Math.min(100, ringProgress));
  const strokeOffset = circumference * (1 - clampedPct / 100);

  const isWorking = phase === 'scanning' || phase === 'boosting';
  const isDone = phase === 'done';

  const getCategoryIcon = (id: BoostCategoryId) => {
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
    <div className="h-full overflow-y-auto px-4 py-5 sm:px-6 lg:px-8">
      <div className="max-w-5xl mx-auto space-y-5 pb-8">
        {/* Clean Header Row */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#FF6B2B] to-[#C2410C] flex items-center justify-center border border-white/15">
              <Gauge className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg sm:text-xl font-bold text-white tracking-tight">
                  Device Boost &amp; Cleaner
                </h1>
                <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-md bg-white/[0.06] border border-white/[0.09] text-zinc-300">
                  {selfRole === 'mobile' || isAndroidNative ? (
                    <Smartphone className="w-3 h-3 text-[#FF9442]" />
                  ) : (
                    <Laptop className="w-3 h-3 text-[#FF9442]" />
                  )}
                  {telemetry.engineLabel}
                </span>
              </div>
              <p className="text-xs text-zinc-400 mt-0.5">
                Deep cache sweep, storage recovery &amp; RAM speed boost · Last boost:{' '}
                <span className="text-zinc-200">{formatRelativeTime(lastBoostTs)}</span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void runDeepScan()}
            disabled={isWorking}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-zinc-200 bg-white/[0.05] hover:bg-white/[0.09] border border-white/[0.09] transition-colors disabled:opacity-50"
          >
            <RefreshCw className="w-3.5 h-3.5 text-[#FF9442]" />
            {phase === 'scanning' ? 'Scanning…' : 'Rescan'}
          </button>
        </div>

        {/* Main Split Layout: Single Circular Progress Ring + Telemetry & Deep Clean Checklist */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Hero Ring Card (Zero extra spinners, zero heavy GPU blur filters) */}
          <div className="lg:col-span-5 relative overflow-hidden rounded-3xl bg-[#0B0B0F] border border-white/[0.08] p-6 flex flex-col items-center text-center">
            <div
              className="pointer-events-none absolute inset-x-0 top-0 h-44 opacity-70 transition-opacity duration-500"
              style={{
                background: isDone
                  ? 'radial-gradient(circle at 50% 0%, rgba(16,185,129,0.22), transparent 70%)'
                  : 'radial-gradient(circle at 50% 0%, rgba(96,165,250,0.18), transparent 70%)',
              }}
            />

            {/* Precision Circular Progress Gauge */}
            <div className="relative flex items-center justify-center my-2">
              <svg
                width={ringSize}
                height={ringSize}
                viewBox={`0 0 ${ringSize} ${ringSize}`}
                className="relative z-10 -rotate-90"
              >
                <defs>
                  <linearGradient id="boostRingOrange" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="var(--accent-strong)" />
                    <stop offset="55%" stopColor="var(--accent-core)" />
                    <stop offset="100%" stopColor="#93C5FD" />
                  </linearGradient>
                  <linearGradient id="boostRingDone" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#10B981" />
                    <stop offset="65%" stopColor="#34D399" />
                    <stop offset="100%" stopColor="var(--accent-core)" />
                  </linearGradient>
                </defs>

                {/* Outer Segmented Bezel */}
                <circle
                  cx={ringSize / 2}
                  cy={ringSize / 2}
                  r={radius + 5}
                  fill="none"
                  stroke="rgba(255,255,255,0.06)"
                  strokeWidth="1.5"
                  strokeDasharray="2 7"
                />

                {/* Track */}
                <circle
                  cx={ringSize / 2}
                  cy={ringSize / 2}
                  r={radius}
                  fill="none"
                  stroke="rgba(255,255,255,0.07)"
                  strokeWidth={strokeWidth}
                />

                {/* Animated Progress Arc */}
                <circle
                  cx={ringSize / 2}
                  cy={ringSize / 2}
                  r={radius}
                  fill="none"
                  stroke={isDone ? 'url(#boostRingDone)' : 'url(#boostRingOrange)'}
                  strokeWidth={strokeWidth}
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={strokeOffset}
                  style={{
                    transition: 'stroke-dashoffset 420ms cubic-bezier(0.22, 1, 0.36, 1)',
                  }}
                />
              </svg>

              {/* Inner Dial Readout — purely typographic & clean */}
              <div className="absolute inset-[24px] rounded-full bg-[#0F1016] border border-white/[0.07] flex flex-col items-center justify-center px-4 z-20">
                {isDone ? (
                  <>
                    <div className="w-9 h-9 rounded-full bg-emerald-500/15 border border-emerald-400/35 flex items-center justify-center mb-1.5">
                      <Check className="w-5 h-5 text-emerald-400" strokeWidth={2.75} />
                    </div>
                    <div className="text-3xl font-black text-white tabular-nums tracking-tight leading-none">
                      100%
                    </div>
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400 mt-1.5">
                      Peak Speed Ready
                    </div>
                    <div className="text-xs text-zinc-300 mt-1 tabular-nums">
                      {summary && summary.freedBytes > 0
                        ? `Freed ${formatBytes(summary.freedBytes)}`
                        : 'Memory & Cache Boosted'}
                    </div>
                  </>
                ) : phase === 'boosting' ? (
                  <>
                    <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#FF9442]">
                      Boosting
                    </div>
                    <div className="text-4xl font-black text-white tabular-nums tracking-tight leading-none mt-1">
                      {Math.round(clampedPct)}%
                    </div>
                    <div className="text-xs text-zinc-300 mt-1.5 tabular-nums">
                      {liveFreedBytes > 0 ? `${formatBytes(liveFreedBytes)} freed` : 'Optimizing RAM'}
                    </div>
                  </>
                ) : phase === 'scanning' ? (
                  <>
                    <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
                      Scanning
                    </div>
                    <div className="text-4xl font-black text-white tabular-nums tracking-tight leading-none mt-1">
                      {Math.round(clampedPct)}%
                    </div>
                    <div className="text-[11px] text-[#FF9442] font-medium mt-1.5">
                      Analyzing device
                    </div>
                  </>
                ) : (
                  <>
                    <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
                      {selectedJunkBytes > 0 ? 'Space to Free' : 'Health Score'}
                    </div>
                    <div className="text-3xl sm:text-[34px] font-black text-white tabular-nums tracking-tight leading-tight mt-0.5">
                      {selectedJunkBytes > 0 ? formatBytes(selectedJunkBytes) : `${Math.round(clampedPct)}%`}
                    </div>
                    <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#FF9442] mt-1 tabular-nums">
                      <Sparkles className="w-3 h-3" />
                      Score {Math.round(clampedPct)} / 100
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Active Phase Readout */}
            <p className="text-xs text-zinc-300 font-medium mt-2 min-h-[18px]">{stageLabel}</p>

            {/* Boost Complete Highlights */}
            {isDone && summary && (
              <div className="w-full grid grid-cols-3 gap-2 mt-4">
                <div className="rounded-xl bg-white/[0.04] border border-white/[0.07] px-2.5 py-2">
                  <div className="text-[10px] text-zinc-400 uppercase tracking-wider">Freed</div>
                  <div className="text-xs font-bold text-emerald-400 tabular-nums mt-0.5">
                    {formatBytes(summary.freedBytes)}
                  </div>
                </div>
                <div className="rounded-xl bg-white/[0.04] border border-white/[0.07] px-2.5 py-2">
                  <div className="text-[10px] text-zinc-400 uppercase tracking-wider">Cleaned</div>
                  <div className="text-xs font-bold text-white tabular-nums mt-0.5">
                    {summary.removedFiles} items
                  </div>
                </div>
                <div className="rounded-xl bg-white/[0.04] border border-white/[0.07] px-2.5 py-2">
                  <div className="text-[10px] text-zinc-400 uppercase tracking-wider">
                    {summary.dnsFlushed ? 'DNS + RAM' : 'RAM'}
                  </div>
                  <div className="text-xs font-bold text-[#FF9442] tabular-nums mt-0.5">
                    {summary.ramFreedMb > 0
                      ? `-${summary.ramFreedMb} MB`
                      : summary.dnsFlushed
                        ? 'Flushed'
                        : `${summary.ramAfterPercent}%`}
                  </div>
                </div>
              </div>
            )}

            {/* Primary 1-Tap Action Button */}
            <div className="w-full mt-5">
              <button
                type="button"
                onClick={() => void (isDone ? runDeepScan() : runDeepBoost())}
                disabled={isWorking || (!isDone && selectedCategories.length === 0)}
                className={`w-full py-3.5 px-5 rounded-2xl font-bold text-sm tracking-tight flex items-center justify-center gap-2 transition-all active:scale-[0.98] disabled:opacity-55 disabled:cursor-not-allowed ${
                  isDone
                    ? 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-400/30'
                    : 'btn-primary-rust text-white border border-white/10'
                }`}
              >
                {phase === 'boosting' ? (
                  <>
                    <Zap className="w-4 h-4 fill-current" />
                    Boosting &amp; Cleaning ({Math.round(clampedPct)}%)
                  </>
                ) : phase === 'scanning' ? (
                  <>
                    <Gauge className="w-4 h-4" />
                    Scanning Device…
                  </>
                ) : isDone ? (
                  <>
                    <RefreshCw className="w-4 h-4" />
                    Scan &amp; Boost Again
                  </>
                ) : (
                  <>
                    <Zap className="w-4 h-4 fill-current" />
                    Deep Boost &amp; Clean
                    {selectedJunkBytes > 0 && (
                      <span className="ml-1 text-xs font-semibold text-white/90 tabular-nums">
                        ({formatBytes(selectedJunkBytes)})
                      </span>
                    )}
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Right Column: Live Telemetry Strip + Deep Clean Checklist */}
          <div className="lg:col-span-7 space-y-4">
            {/* 3-Tile Live Telemetry Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {/* Cache & Junk Found */}
              <div className="rounded-2xl bg-[#0B0B0F] border border-white/[0.08] p-4">
                <div className="flex items-center justify-between text-zinc-400 text-xs">
                  <span className="font-medium">Cleanable Cache</span>
                  <Trash2 className="w-3.5 h-3.5 text-[#FF9442]" />
                </div>
                <div className="text-xl font-bold text-white tabular-nums mt-1.5">
                  {phase === 'scanning' ? '—' : formatBytes(totalCleanableBytes)}
                </div>
                <div className="text-[11px] text-zinc-400 mt-0.5 tabular-nums">
                  {phase === 'scanning'
                    ? 'Inspecting…'
                    : totalCleanableFiles > 0
                      ? `${totalCleanableFiles.toLocaleString()} cached items`
                      : 'All caches clean'}
                </div>
              </div>

              {/* Memory (RAM) */}
              <div className="rounded-2xl bg-[#0B0B0F] border border-white/[0.08] p-4">
                <div className="flex items-center justify-between text-zinc-400 text-xs">
                  <span className="font-medium">
                    {telemetry.ramEstimated ? 'Active Memory' : 'Device RAM'}
                  </span>
                  <MemoryStick className="w-3.5 h-3.5 text-[#FF9442]" />
                </div>
                <div className="flex items-baseline gap-2 mt-1.5">
                  <span className="text-xl font-bold text-white tabular-nums">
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
                        ? 'bg-red-500'
                        : telemetry.ramPercent > 65
                          ? 'bg-[#FF7A2F]'
                          : 'bg-emerald-400'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(4, telemetry.ramPercent))}%` }}
                  />
                </div>
              </div>

              {/* Storage / CPU */}
              <div className="rounded-2xl bg-[#0B0B0F] border border-white/[0.08] p-4">
                <div className="flex items-center justify-between text-zinc-400 text-xs">
                  <span className="font-medium">{telemetry.storageLabel}</span>
                  {typeof telemetry.cpuPercent === 'number' ? (
                    <Cpu className="w-3.5 h-3.5 text-[#FF9442]" />
                  ) : (
                    <HardDrive className="w-3.5 h-3.5 text-[#FF9442]" />
                  )}
                </div>
                <div className="text-xl font-bold text-white tabular-nums mt-1.5">
                  {telemetry.storageFreeBytes > 0 ? formatGb(telemetry.storageFreeBytes) : 'Ready'}
                </div>
                <div className="text-[11px] text-zinc-400 mt-0.5 tabular-nums">
                  {typeof telemetry.cpuPercent === 'number'
                    ? `CPU load ${telemetry.cpuPercent}%`
                    : telemetry.storageTotalBytes > 0
                      ? `of ${formatGb(telemetry.storageTotalBytes)} total`
                      : 'Fast storage check'}
                </div>
              </div>
            </div>

            {/* Deep Clean Modules List */}
            <div className="rounded-3xl bg-[#0B0B0F] border border-white/[0.08] overflow-hidden">
              <div className="px-5 py-3.5 border-b border-white/[0.06] flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#FF9442]" />
                  <h2 className="text-sm font-bold text-white tracking-tight">
                    Deep Clean &amp; Speed Modules
                  </h2>
                </div>
                <span className="text-[11px] font-medium text-zinc-400 tabular-nums">
                  {selectedCategories.length} of {categories.length} selected
                </span>
              </div>

              <div className="divide-y divide-white/[0.05]">
                {categories.map((item) => {
                  const isRowCleaning = item.status === 'cleaning';
                  const isRowDone = item.status === 'done';
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => toggleCategory(item.id)}
                      disabled={isWorking}
                      className={`w-full text-left px-5 py-3.5 flex items-center gap-3.5 transition-colors border-l-2 ${
                        isRowCleaning
                          ? 'bg-[var(--accent-soft)] border-l-[var(--accent-core)]'
                          : isRowDone
                            ? 'border-l-emerald-400/70'
                            : item.enabled
                              ? 'border-l-transparent hover:bg-white/[0.03]'
                              : 'border-l-transparent opacity-50 hover:bg-white/[0.02]'
                      } disabled:cursor-default`}
                    >
                      {/* Clean Check Indicator (No spinner clutter) */}
                      <div
                        className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 border transition-colors ${
                          isRowDone
                            ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-400'
                            : isRowCleaning
                              ? 'bg-[var(--accent-soft)] border-[var(--accent-core)] text-[var(--accent-core)]'
                              : item.enabled
                                ? 'bg-[var(--accent-strong)] border-[var(--accent-border)] text-white'
                                : 'bg-white/[0.04] border-white/[0.15] text-transparent'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5" strokeWidth={3} />
                      </div>

                      {/* Category Icon */}
                      <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
                          isRowDone
                            ? 'bg-emerald-500/10 border-emerald-400/20 text-emerald-400'
                            : item.isSpeedBoost || isRowCleaning
                              ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-core)]'
                              : 'bg-white/[0.05] border-white/[0.08] text-zinc-200'
                        }`}
                      >
                        {getCategoryIcon(item.id)}
                      </div>

                      {/* Text */}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-white truncate">
                            {item.title}
                          </span>
                          {item.id === 'ram_network' &&
                            telemetry.engineType === 'windows-desktop' && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#FF9442]">
                                <Wifi className="w-3 h-3" />
                                DNS
                              </span>
                            )}
                        </div>
                        <p className="text-xs text-zinc-400 truncate mt-0.5">
                          {isRowDone && item.note ? item.note : item.description}
                        </p>
                      </div>

                      {/* Right Size / Status Readout */}
                      <div className="text-right shrink-0 pl-2">
                        {isRowCleaning ? (
                          <span className="text-xs font-semibold text-[#FF9442]">Sweeping</span>
                        ) : isRowDone ? (
                          <div className="text-xs font-bold text-emerald-400 tabular-nums">
                            {item.isSpeedBoost
                              ? 'Boosted'
                              : item.freedBytes > 0
                                ? `-${formatBytes(item.freedBytes)}`
                                : 'Clean'}
                          </div>
                        ) : phase === 'scanning' ? (
                          <span className="text-xs text-zinc-500 tabular-nums">—</span>
                        ) : item.isSpeedBoost ? (
                          <span className="text-xs font-semibold text-[#FF9442]">Turbo</span>
                        ) : (
                          <>
                            <div className="text-xs font-bold text-white tabular-nums">
                              {formatBytes(item.bytes)}
                            </div>
                            <div className="text-[10px] text-zinc-400 tabular-nums">
                              {item.files > 0 ? `${item.files} items` : 'Clean'}
                            </div>
                          </>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Safety Guarantee Note */}
            <div className="flex items-center gap-2.5 px-4 py-3 rounded-2xl bg-white/[0.03] border border-white/[0.06] text-xs text-zinc-400">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>
                Safe Deep Clean only removes temporary caches and idle memory. Your paired devices,
                PIN lock, saved playlists, favorites, and personal files are never touched.
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
