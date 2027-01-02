import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { needsNativeApkUpgrade, type AndroidNativeBridge } from './nativePermissions';

const ENV_META = (import.meta as unknown as { env?: Record<string, string | undefined> }).env || {};
export const APP_VERSION = (ENV_META.VITE_APP_VERSION || '1.2.0').replace(/^v/i, '');
export const APP_BUILD_SHA = (ENV_META.VITE_BUILD_SHA || '').slice(0, 7);

export function isLiteAppVariant(): boolean {
  if (ENV_META.VITE_APP_VARIANT === 'lite') return true;
  if (typeof document !== 'undefined' && document.title === 'AD Lite') return true;
  return false;
}

const AUTO_CHECK_STORAGE_KEY = 'ad_rusty_auto_update_check_v1';
const DISMISSED_VERSION_KEY = 'ad_rusty_dismissed_update_v1';
export const DEFAULT_GITHUB_REPO = 'abdelghani-dari/AD-Rusty';

export interface UpdateCheckInfo {
  currentVersion: string;
  nativeBinaryVersion?: string;
  latestVersion: string;
  updateAvailable: boolean;
  needsNativeApk?: boolean;
  requiresFullInstall?: boolean;
  releaseNotes: string;
  publishedAt?: string;
  releaseUrl?: string;
  windowsExeUrl: string;
  androidApkUrl: string;
  webZipUrl?: string;
  supportsDirectInstall: boolean;
}

export type UpdateInstallPhase =
  | 'idle'
  | 'checking'
  | 'downloading'
  | 'installing'
  | 'applied'
  | 'permission_required'
  | 'error';

export function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function getAndroidBridge(): AndroidNativeBridge | null {
  if (typeof window === 'undefined') return null;
  const b = (window as unknown as { AdRustyAndroid?: AndroidNativeBridge }).AdRustyAndroid;
  return b || null;
}

export function getInstalledAppVersion(): string {
  const bridge = getAndroidBridge();
  if (bridge?.getAppVersion) {
    try {
      const v = bridge.getAppVersion();
      if (v && v.trim()) return v.trim().replace(/^v/i, '');
    } catch {
      // Fallback
    }
  }
  return APP_VERSION;
}

export interface AppUpdaterApi {
  currentVersion: string;
  buildSha: string;
  info: UpdateCheckInfo | null;
  phase: UpdateInstallPhase;
  percent: number;
  statusMessage: string;
  errorMessage: string | null;
  lastCheckedAt: number | null;
  autoCheck: boolean;
  bannerDismissed: boolean;
  dismissBanner: () => void;
  setAutoCheck: (next: boolean) => void;
  checkForUpdates: (repoOverride?: string, quiet?: boolean) => Promise<UpdateCheckInfo | null>;
  installUpdateNow: () => Promise<void>;
  isDirectCapable: boolean;
  needsNativeApk: boolean;
  requiresFullInstall: boolean;
  downloadFullInstaller: () => void;
}

export function useAppUpdater(
  selfRole: 'pc' | 'mobile' | 'bridge',
  disabled = false
): AppUpdaterApi {
  const [currentVersion, setCurrentVersion] = useState<string>(() => getInstalledAppVersion());
  const [info, setInfo] = useState<UpdateCheckInfo | null>(null);
  const [phase, setPhase] = useState<UpdateInstallPhase>('idle');
  const [percent, setPercent] = useState<number>(0);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = useState<number | null>(null);
  const [dismissedVersion, setDismissedVersion] = useState<string>(() => {
    try {
      return localStorage.getItem(DISMISSED_VERSION_KEY) || '';
    } catch {
      return '';
    }
  });
  const [autoCheck, setAutoCheckState] = useState<boolean>(() => {
    try {
      const raw = localStorage.getItem(AUTO_CHECK_STORAGE_KEY);
      return raw === null ? true : raw === '1';
    } catch {
      return true;
    }
  });

  const pollTimerRef = useRef<number | null>(null);
  const stallWatchdogRef = useRef<number | null>(null);
  const phaseRef = useRef<UpdateInstallPhase>('idle');
  const initialCheckedRef = useRef(false);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  const clearStallWatchdog = useCallback(() => {
    if (stallWatchdogRef.current !== null) {
      window.clearTimeout(stallWatchdogRef.current);
      stallWatchdogRef.current = null;
    }
  }, []);

  const armStallWatchdog = useCallback(
    (timeoutMs: number, message: string) => {
      clearStallWatchdog();
      stallWatchdogRef.current = window.setTimeout(() => {
        stallWatchdogRef.current = null;
        if (phaseRef.current === 'downloading' || phaseRef.current === 'installing') {
          setPhase('error');
          setStatusMessage('');
          setErrorMessage(message);
        }
      }, timeoutMs);
    },
    [clearStallWatchdog]
  );

  const setAutoCheck = useCallback((next: boolean) => {
    setAutoCheckState(next);
    try {
      localStorage.setItem(AUTO_CHECK_STORAGE_KEY, next ? '1' : '0');
    } catch {
      // Ignore
    }
  }, []);

  const dismissBanner = useCallback(() => {
    const target = info?.latestVersion || '';
    setDismissedVersion(target);
    try {
      if (target) localStorage.setItem(DISMISSED_VERSION_KEY, target);
    } catch {
      // Ignore
    }
  }, [info?.latestVersion]);

  // Listen for native Android APK download/install progress events
  useEffect(() => {
    if (disabled) return;
    const onAndroidProgress = (ev: Event) => {
      const detail = (ev as CustomEvent<{
        status?: UpdateInstallPhase;
        percent?: number;
        message?: string;
        error?: string | null;
      }>).detail;
      if (!detail) return;
      if (detail.status) {
        setPhase(detail.status);
        if (detail.status === 'downloading') {
          armStallWatchdog(
            45_000,
            'Download stalled — tap Update to retry or use Installer below.'
          );
        } else if (detail.status === 'installing') {
          armStallWatchdog(
            18_000,
            'Installer took too long — tap Update to retry or use Installer below.'
          );
        } else {
          clearStallWatchdog();
        }
      }
      if (typeof detail.percent === 'number') setPercent(detail.percent);
      if (typeof detail.message === 'string') setStatusMessage(detail.message);
      setErrorMessage(detail.error ?? null);
    };
    // Also recover cleanly if user returns from Android's package installer on an older APK build
    const onVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return;
      if (phaseRef.current === 'installing' && getAndroidBridge()?.downloadAndInstallUpdate) {
        window.setTimeout(() => {
          if (phaseRef.current === 'installing') {
            clearStallWatchdog();
            setPhase('idle');
            setStatusMessage('Install paused or cancelled — tap Update to retry');
          }
        }, 1200);
      }
    };
    window.addEventListener('ad-rusty-update-progress', onAndroidProgress);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('ad-rusty-update-progress', onAndroidProgress);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [disabled, armStallWatchdog, clearStallWatchdog]);

  useEffect(() => {
    return () => {
      if (pollTimerRef.current) window.clearInterval(pollTimerRef.current);
      clearStallWatchdog();
    };
  }, [clearStallWatchdog]);

  const checkForUpdates = useCallback(async (repoOverride?: string, quiet = false): Promise<UpdateCheckInfo | null> => {
    if (!quiet) setPhase('checking');
    setErrorMessage(null);
    const repo =
      repoOverride && /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repoOverride.trim())
        ? repoOverride.trim()
        : DEFAULT_GITHUB_REPO;

    const isLite = isLiteAppVariant();
    const androidBridge = getAndroidBridge();
    const isAndroidNative = Boolean(androidBridge?.downloadAndInstallUpdate);

    // 1. Prefer local server / built-in Rust host endpoint when checking default repo on PC/web (never for AD Lite)
    if (!isLite && !isAndroidNative && repo === DEFAULT_GITHUB_REPO) {
      try {
        const res = await fetch('/api/updates/check');
        if (res.ok) {
          const data = (await res.json()) as {
            ok?: boolean;
            currentVersion?: string;
            nativeBinaryVersion?: string;
            latestVersion?: string;
            releaseNotes?: string;
            publishedAt?: string;
            releaseUrl?: string;
            windowsExeUrl?: string;
            androidApkUrl?: string;
            webZipUrl?: string;
            supportsDirectInstall?: boolean;
          };
          if (data.ok) {
            const serverVer = (data.currentVersion || currentVersion).replace(/^v/i, '');
            const nativeBinVer = (data.nativeBinaryVersion || '').replace(/^v/i, '');
            const effectiveCurrent =
              compareSemver(serverVer, currentVersion) > 0 ? serverVer : currentVersion;
            if (effectiveCurrent !== currentVersion) {
              setCurrentVersion(effectiveCurrent);
            }
            const latest = (data.latestVersion || effectiveCurrent).replace(/^v/i, '');
            const nativeBehind =
              nativeBinVer.length > 0
                ? compareSemver(latest, nativeBinVer) > 0
                : compareSemver(latest, effectiveCurrent) > 0;
            const result: UpdateCheckInfo = {
              currentVersion: effectiveCurrent,
              nativeBinaryVersion: nativeBinVer || undefined,
              latestVersion: latest,
              updateAvailable: compareSemver(latest, effectiveCurrent) > 0 || nativeBehind,
              requiresFullInstall: nativeBehind,
              releaseNotes: data.releaseNotes || '',
              publishedAt: data.publishedAt,
              releaseUrl: data.releaseUrl,
              windowsExeUrl:
                data.windowsExeUrl ||
                `https://github.com/${repo}/releases/latest/download/AD-Rusty-Setup.exe`,
              androidApkUrl:
                data.androidApkUrl ||
                `https://github.com/${repo}/releases/latest/download/AD-Rusty.apk`,
              webZipUrl: data.webZipUrl,
              supportsDirectInstall: Boolean(data.supportsDirectInstall),
            };
            setInfo(result);
            setLastCheckedAt(Date.now());
            setPhase('idle');
            return result;
          }
        }
      } catch {
        // Fall through to direct GitHub Releases API check
      }
    }

    // 2. Direct GitHub Releases API check (works cleanly on Android APK & custom repo)
    try {
      const gh = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
        headers: { Accept: 'application/vnd.github+json' },
        cache: 'no-store',
      });
      if (!gh.ok) {
        throw new Error('No published release found yet');
      }
      const data = (await gh.json()) as {
        tag_name?: string;
        body?: string;
        published_at?: string;
        html_url?: string;
        assets?: Array<{ name?: string; browser_download_url?: string }>;
      };
      const isLite = isLiteAppVariant();
      const rawBody = String(data.body || '');
      const tagFallback = String(data.tag_name || currentVersion).replace(/^v/i, '');
      const targetKey = isLite ? 'lite' : isAndroidNative ? 'android' : 'win';
      const metaBlock = rawBody.match(/ad-rusty-versions:([^\n>-]+)/i)?.[1] || '';
      const platformVerMatch = metaBlock.match(new RegExp(`\\b${targetKey}=v?([0-9]+\\.[0-9]+\\.[0-9]+)`, 'i'));
      const latest = (platformVerMatch?.[1] || tagFallback).replace(/^v/i, '');
      let windowsExeUrl = `https://github.com/${repo}/releases/latest/download/AD-Rusty-Setup.exe`;
      let androidApkUrl = `https://github.com/${repo}/releases/latest/download/${isLite ? 'AD-Lite.apk' : 'AD-Rusty.apk'}`;
      let foundLiteApk = false;
      let webZipUrl: string | undefined;
      for (const asset of data.assets || []) {
        const lower = (asset.name || '').toLowerCase();
        if (lower.endsWith('.exe') && asset.browser_download_url) {
          windowsExeUrl = asset.browser_download_url;
        } else if (lower.endsWith('.apk') && asset.browser_download_url) {
          if (isLite) {
            if (lower.includes('lite')) {
              androidApkUrl = asset.browser_download_url;
              foundLiteApk = true;
            }
          } else if (!lower.includes('lite')) {
            androidApkUrl = asset.browser_download_url;
          }
        } else if (!isLite && lower.endsWith('.zip') && lower.includes('web') && asset.browser_download_url) {
          webZipUrl = asset.browser_download_url;
        }
      }
      const needsApk = !isLite && isAndroidNative && needsNativeApkUpgrade();
      const versionAhead = compareSemver(latest, currentVersion) > 0;
      const liteHasRelease = !isLite || foundLiteApk;
      const result: UpdateCheckInfo = {
        currentVersion,
        latestVersion: latest,
        updateAvailable: liteHasRelease && (versionAhead || needsApk),
        needsNativeApk: needsApk,
        requiresFullInstall: versionAhead || needsApk,
        releaseNotes: String(data.body || '').slice(0, 1600),
        publishedAt: data.published_at,
        releaseUrl: data.html_url,
        windowsExeUrl,
        androidApkUrl,
        webZipUrl,
        supportsDirectInstall: isAndroidNative,
      };
      setInfo(result);
      setLastCheckedAt(Date.now());
      setPhase('idle');
      return result;
    } catch (err) {
      if (quiet) {
        setPhase('idle');
        return null;
      }
      const rawMsg = err instanceof Error ? err.message : '';
      const friendly =
        !rawMsg || /failed to fetch|networkerror|load failed|aborted/i.test(rawMsg)
          ? 'Offline or unable to reach update server'
          : rawMsg;
      setPhase('error');
      setErrorMessage(friendly);
      return null;
    }
  }, [currentVersion]);

  // Quiet background check shortly after app launch when Auto-Check is enabled
  useEffect(() => {
    if (disabled || !autoCheck || initialCheckedRef.current) return;
    initialCheckedRef.current = true;
    const timer = window.setTimeout(() => {
      void checkForUpdates(undefined, true);
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [disabled, autoCheck, checkForUpdates]);

  // Trigger direct in-place update:
  // - Android APK: instant live OTA web-bundle hot-apply (zero quit/reinstall!), fallback to in-place APK installer
  // - Windows .exe: silent NSIS /S upgrade + automatic relaunch
  // - Web/PWA: live Service Worker refresh or direct installer download
  const installUpdateNow = useCallback(async () => {
    const targetInfo = info || (await checkForUpdates());
    if (!targetInfo) return;

    const isLite = isLiteAppVariant();
    const androidBridge = getAndroidBridge();
    if (selfRole === 'mobile' && androidBridge) {
      const mustUpgradeApk = isLite || needsNativeApkUpgrade() || Boolean(targetInfo.needsNativeApk);
      // Use lightweight instant in-place OTA update when no native Android binary upgrade is required (full app only)
      if (!isLite && !mustUpgradeApk && targetInfo.webZipUrl && androidBridge.downloadAndApplyLiveUpdate) {
        setPhase('downloading');
        setPercent(4);
        setStatusMessage('Downloading lightweight live update...');
        setErrorMessage(null);
        armStallWatchdog(
          45_000,
          'Live update stalled — tap Update to retry or use Installer below.'
        );
        androidBridge.downloadAndApplyLiveUpdate(targetInfo.webZipUrl, targetInfo.latestVersion);
        return;
      }
      // Full in-place native APK install (AD Lite ALWAYS installs AD-Lite.apk directly)
      if (androidBridge.downloadAndInstallUpdate && targetInfo.androidApkUrl) {
        setPhase('downloading');
        setPercent(2);
        setStatusMessage(isLite ? 'Downloading AD Lite update...' : 'Downloading Android update...');
        setErrorMessage(null);
        armStallWatchdog(
          45_000,
          'Download stalled — tap Update to retry or use Installer below.'
        );
        androidBridge.downloadAndInstallUpdate(targetInfo.androidApkUrl);
        return;
      }
    }

    if (selfRole === 'pc' && targetInfo.supportsDirectInstall) {
      setPhase('downloading');
      setPercent(0);
      setStatusMessage('Downloading full desktop update...');
      setErrorMessage(null);
      try {
        const res = await fetch('/api/updates/install', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url: targetInfo.windowsExeUrl,
            latestVersion: targetInfo.latestVersion,
            mode: 'native',
          }),
        });
        if (!res.ok) {
          throw new Error('Updater could not start');
        }
        if (pollTimerRef.current) window.clearInterval(pollTimerRef.current);
        pollTimerRef.current = window.setInterval(async () => {
          try {
            const stRes = await fetch('/api/updates/status');
            if (!stRes.ok) return;
            const st = (await stRes.json()) as {
              status: UpdateInstallPhase;
              percent: number;
              message: string;
              error: string | null;
            };
            setPhase(st.status);
            setPercent(st.percent);
            setStatusMessage(st.message);
            if (st.error) setErrorMessage(st.error);
            if (st.status === 'applied') {
              if (pollTimerRef.current) {
                window.clearInterval(pollTimerRef.current);
                pollTimerRef.current = null;
              }
              setCurrentVersion(targetInfo.latestVersion);
              window.setTimeout(() => {
                void (async () => {
                  try {
                    if ('serviceWorker' in navigator) {
                      const regs = await navigator.serviceWorker.getRegistrations();
                      await Promise.all(regs.map((r) => r.unregister()));
                    }
                    if ('caches' in window) {
                      const keys = await caches.keys();
                      await Promise.all(keys.map((k) => caches.delete(k)));
                    }
                  } catch {
                    // Ignore cache cleanup errors
                  }
                  const u = new URL(window.location.href);
                  u.searchParams.set('v', String(Date.now()));
                  window.location.replace(u.toString());
                })();
              }, 300);
              return;
            }
            if (st.status === 'error' || st.status === 'idle') {
              if (pollTimerRef.current) {
                window.clearInterval(pollTimerRef.current);
                pollTimerRef.current = null;
              }
            }
          } catch {
            // App process is restarting cleanly into the updated version!
          }
        }, 350);
      } catch (err) {
        setPhase('error');
        setErrorMessage(err instanceof Error ? err.message : 'Failed to start update');
      }
      return;
    }

    // Web/PWA: try live Service Worker refresh first before falling back to installer download
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg) {
          await reg.update();
          if (reg.waiting) {
            reg.waiting.postMessage({ type: 'SKIP_WAITING' });
            window.location.reload();
            return;
          }
        }
      } catch {
        // Fallback below
      }
    }

    const url = selfRole === 'mobile' ? targetInfo.androidApkUrl : targetInfo.windowsExeUrl;
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }, [info, checkForUpdates, selfRole]);

  const downloadFullInstaller = useCallback(() => {
    const fallbackUrl =
      selfRole === 'mobile'
        ? `https://github.com/${DEFAULT_GITHUB_REPO}/releases/latest/download/${isLiteAppVariant() ? 'AD-Lite.apk' : 'AD-Rusty.apk'}`
        : `https://github.com/${DEFAULT_GITHUB_REPO}/releases/latest/download/AD-Rusty-Setup.exe`;
    const url =
      selfRole === 'mobile'
        ? info?.androidApkUrl || fallbackUrl
        : info?.windowsExeUrl || fallbackUrl;
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }, [info?.androidApkUrl, info?.windowsExeUrl, selfRole]);

  const bannerDismissed = Boolean(info?.latestVersion && dismissedVersion === info.latestVersion);

  return {
    currentVersion,
    buildSha: APP_BUILD_SHA,
    info,
    phase,
    percent,
    statusMessage,
    errorMessage,
    lastCheckedAt,
    autoCheck,
    bannerDismissed,
    dismissBanner,
    setAutoCheck,
    checkForUpdates,
    installUpdateNow,
    isDirectCapable:
      Boolean(getAndroidBridge()?.downloadAndApplyLiveUpdate) ||
      Boolean(getAndroidBridge()?.downloadAndInstallUpdate) ||
      Boolean(info?.supportsDirectInstall),
    needsNativeApk: selfRole === 'mobile' && needsNativeApkUpgrade(),
    requiresFullInstall: Boolean(
      info?.requiresFullInstall || (selfRole === 'mobile' && needsNativeApkUpgrade())
    ),
    downloadFullInstaller,
  };
}

const AppUpdaterContext = createContext<AppUpdaterApi | null>(null);

export const AppUpdaterProvider: React.FC<{
  selfRole: 'pc' | 'mobile';
  disabled?: boolean;
  children: React.ReactNode;
}> = ({ selfRole, disabled = false, children }) => {
  const updater = useAppUpdater(selfRole, disabled);
  return React.createElement(AppUpdaterContext.Provider, { value: updater }, children);
};

export function useSharedUpdater(fallbackRole: 'pc' | 'mobile' = 'pc'): AppUpdaterApi {
  const ctx = useContext(AppUpdaterContext);
  const local = useAppUpdater(fallbackRole, Boolean(ctx));
  return ctx || local;
}
