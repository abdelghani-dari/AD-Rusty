import { useCallback, useEffect, useState } from 'react';
import type {
  DeviceControlCommand,
  KeyboardEventPayload,
  PeerDeviceTelemetry,
} from '../types/rusty';

export type PermissionKey = 'camera' | 'microphone' | 'media' | 'notifications';
export type PermissionStatus = 'granted' | 'prompt' | 'denied' | 'permanently_denied';

export type PermissionStatusMap = Record<PermissionKey, PermissionStatus>;

export interface AndroidNativeBridge {
  getPermissionStatus?: (key: string) => string;
  requestPermission?: (key: string) => void;
  requestAllPermissions?: () => void;
  openAppSettings?: () => void;
  getAllStatusesJson?: () => string;
  getAppVersion?: () => string;
  canRequestPackageInstalls?: () => boolean;
  openInstallUnknownAppsSettings?: () => void;
  downloadAndInstallUpdate?: (apkUrl: string) => void;
  downloadAndApplyLiveUpdate?: (zipUrl: string, targetVersion: string) => void;
  pickSharedFolder?: () => void;
  listSharedFolder?: (relPath: string) => string;
  readSharedFileBase64?: (relPath: string) => string;
  readSharedThumbnailBase64?: (relPath: string, maxPx?: number) => string;
  getRecentMediaThumbnails?: (limit: number) => string;
  getRecentMediaThumbnailsPaged?: (limit: number, offset: number) => string;
  readMediaStoreImageBase64?: (mediaId: number) => string;
  saveDownloadedFile?: (fileName: string, mimeType: string, base64Data: string) => boolean;
  readClipboardText?: () => string;
  writeClipboardText?: (text: string) => boolean;
  startScreenCast?: () => void;
  stopScreenCast?: () => void;
  supportsSystemAudioCapture?: () => boolean;
  startSystemAudioCapture?: () => void;
  stopSystemAudioCapture?: () => void;
  showMessageNotification?: (title: string, body: string, count?: number) => void;
  supportsUdpAudioBridge?: () => boolean;
  isUdpAudioBridgeStreaming?: () => boolean;
  isUdpAudioBridgeMic?: () => boolean;
  startUdpAudioBridge?: (configJson: string, useMic: boolean) => void;
  stopUdpAudioBridge?: () => void;
  openExternalUrl?: (url: string) => boolean;
  isBluetoothEnabled?: () => boolean;
  setBluetoothEnabled?: (enabled: boolean) => boolean;
  hasNotificationAccess?: () => boolean;
  openNotificationAccessSettings?: () => void;
  consumePendingShareText?: () => string;
  isBiometricAvailable?: () => boolean;
  authenticateBiometric?: (requestId: string, title: string, subtitle: string) => void;
  isAppLockEnabled?: () => boolean;
  setAppLockEnabled?: (enabled: boolean) => boolean;
  getAppLockMode?: () => string;
  setAppLockMode?: (mode: string) => void;
  getNativeBridgeVersion?: () => number;
  isAccessibilityControlEnabled?: () => boolean;
  openAccessibilitySettings?: () => void;
  openAppInfoSettings?: () => void;
  setMirrorQuality?: (preset: string) => void;
  dispatchRemoteTouch?: (xRatio: number, yRatio: number, kind: string, scrollY: number) => boolean;
  dispatchRemoteSwipe?: (
    x1Ratio: number,
    y1Ratio: number,
    x2Ratio: number,
    y2Ratio: number,
    durationMs: number
  ) => boolean;
  isRemoteKeyboardEnabled?: () => boolean;
  isRemoteKeyboardSelected?: () => boolean;
  openKeyboardSettings?: () => void;
  showKeyboardPicker?: () => void;
  setRemoteKeyboardEndpoint?: (origin: string, roomId: string, token: string) => void;
  sendRemoteKeyInput?: (
    action: string,
    text: string,
    keyName: string,
    deleteCount: number,
    timestamp?: number
  ) => boolean;
  setAppBadgeCount?: (messageCount: number, hasActionDot: boolean) => void;
  showIncomingMessageNotification?: (sender: string, preview: string, unreadCount: number) => void;
  getLocalStreamProxyOrigin?: () => string;
  setVideoFullscreenMode?: (enabled: boolean) => void;
  openInExternalPlayer?: (url: string, title?: string) => boolean;
  scanDeviceBoost?: () => string;
  runDeviceBoostClean?: (categoriesJson: string) => string;
  getDeviceName?: () => string;
  getDeviceTelemetryJson?: () => string;
  executeDeviceControl?: (commandJson: string) => string;
  setBackgroundKeepAlive?: (enabled: boolean, peerName: string) => void;
}

export const REQUIRED_NATIVE_BRIDGE_VERSION = 5;

export function getAndroidNativeBridgeVersion(): number {
  const bridge = getAndroidNativeBridge();
  if (!bridge) return 0;
  try {
    if (typeof bridge.getNativeBridgeVersion === 'function') {
      const v = Number(bridge.getNativeBridgeVersion());
      return Number.isFinite(v) ? v : 0;
    }
  } catch {
    // Older APK without getNativeBridgeVersion
  }
  return 0;
}

export function needsNativeApkUpgrade(): boolean {
  const bridge = getAndroidNativeBridge();
  if (!bridge) return false;
  if (getAndroidNativeBridgeVersion() < REQUIRED_NATIVE_BRIDGE_VERSION) return true;
  if (typeof bridge.supportsSystemAudioCapture !== 'function') return true;
  if (typeof bridge.authenticateBiometric !== 'function') return true;
  if (typeof bridge.isAccessibilityControlEnabled !== 'function') return true;
  if (typeof bridge.getDeviceTelemetryJson !== 'function') return true;
  if (typeof bridge.executeDeviceControl !== 'function') return true;
  if (typeof bridge.scanDeviceBoost !== 'function') return true;
  return false;
}

const LAST_SERVER_ORIGIN_KEY = 'ad_rusty_last_server_origin_v1';
const DESKTOP_STARTUP_PROMPTED_KEY = 'ad_rusty_desktop_perm_primed_v1';

export function getAndroidNativeBridge(): AndroidNativeBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = (window as unknown as { AdRustyAndroid?: AndroidNativeBridge }).AdRustyAndroid;
  return bridge && typeof bridge.getPermissionStatus === 'function' ? bridge : null;
}

function getAndroidBridge(): AndroidNativeBridge | null {
  return getAndroidNativeBridge();
}

export function hasAndroidPermissionBridge(): boolean {
  return Boolean(getAndroidBridge());
}

export function isNativeCapacitorRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return Boolean(cap?.isNativePlatform?.());
}

export function sanitizeServerOrigin(raw?: string | null): string {
  if (!raw) return '';
  let candidate = raw.trim();
  if (!candidate) return '';
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `http://${candidate}`;
  }
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    if (!parsed.hostname) return '';
    return parsed.origin;
  } catch {
    return '';
  }
}

export function getSavedLastServerOrigin(): string {
  try {
    return sanitizeServerOrigin(localStorage.getItem(LAST_SERVER_ORIGIN_KEY));
  } catch {
    return '';
  }
}

export function saveLastServerOrigin(origin: string) {
  const clean = sanitizeServerOrigin(origin);
  if (!clean) return;
  try {
    localStorage.setItem(LAST_SERVER_ORIGIN_KEY, clean);
  } catch {
    // Ignore storage error
  }
}

function normalizeStatus(raw: string | undefined): PermissionStatus {
  if (raw === 'granted') return 'granted';
  if (raw === 'permanently_denied') return 'permanently_denied';
  if (raw === 'denied') return 'denied';
  return 'prompt';
}

async function queryBrowserPermission(name: 'camera' | 'microphone' | 'notifications'): Promise<PermissionStatus> {
  if (name === 'notifications') {
    if (typeof Notification === 'undefined') return 'granted';
    if (Notification.permission === 'granted') return 'granted';
    if (Notification.permission === 'denied') return 'denied';
    return 'prompt';
  }
  try {
    if (navigator.permissions?.query) {
      const result = await navigator.permissions.query({ name: name as PermissionName });
      if (result.state === 'granted') return 'granted';
      if (result.state === 'denied') return 'denied';
      return 'prompt';
    }
  } catch {
    // Some WebViews do not support permissions.query for camera/microphone
  }
  return 'prompt';
}

export async function getPermissionStatuses(): Promise<PermissionStatusMap> {
  const bridge = getAndroidBridge();
  if (bridge?.getAllStatusesJson) {
    try {
      const parsed = JSON.parse(bridge.getAllStatusesJson()) as Record<string, string>;
      return {
        camera: normalizeStatus(parsed.camera),
        microphone: normalizeStatus(parsed.microphone),
        media: normalizeStatus(parsed.media),
        notifications: normalizeStatus(parsed.notifications),
      };
    } catch {
      // Fall through to per-key checks
    }
  }
  if (bridge?.getPermissionStatus) {
    return {
      camera: normalizeStatus(bridge.getPermissionStatus('camera')),
      microphone: normalizeStatus(bridge.getPermissionStatus('microphone')),
      media: normalizeStatus(bridge.getPermissionStatus('media')),
      notifications: normalizeStatus(bridge.getPermissionStatus('notifications')),
    };
  }

  const [camera, microphone, notifications] = await Promise.all([
    queryBrowserPermission('camera'),
    queryBrowserPermission('microphone'),
    queryBrowserPermission('notifications'),
  ]);

  return {
    camera,
    microphone,
    media: 'granted',
    notifications,
  };
}

function waitForAndroidPermissionEvent(timeoutMs = 15000): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.removeEventListener('ad-rusty-permissions-changed', onChange);
      window.clearTimeout(timer);
      resolve();
    };
    const onChange = () => finish();
    window.addEventListener('ad-rusty-permissions-changed', onChange, { once: true });
    const timer = window.setTimeout(finish, timeoutMs);
  });
}

export async function requestSinglePermission(key: PermissionKey): Promise<PermissionStatus> {
  const bridge = getAndroidBridge();
  if (bridge?.requestPermission) {
    const current = normalizeStatus(bridge.getPermissionStatus?.(key));
    if (current === 'granted') return 'granted';
    const wait = waitForAndroidPermissionEvent();
    bridge.requestPermission(key);
    await wait;
    return normalizeStatus(bridge.getPermissionStatus?.(key));
  }

  if (key === 'notifications') {
    if (typeof Notification === 'undefined') return 'granted';
    if (Notification.permission === 'granted') return 'granted';
    try {
      const res = await Notification.requestPermission();
      return res === 'granted' ? 'granted' : 'denied';
    } catch {
      return 'denied';
    }
  }

  if (key === 'camera' || key === 'microphone') {
    if (!navigator.mediaDevices?.getUserMedia) return 'denied';
    try {
      const stream = await navigator.mediaDevices.getUserMedia(
        key === 'camera' ? { video: true, audio: false } : { audio: true, video: false }
      );
      stream.getTracks().forEach((t) => t.stop());
      return 'granted';
    } catch {
      return 'denied';
    }
  }

  return 'granted';
}

export async function requestAllMissingPermissions(): Promise<PermissionStatusMap> {
  const bridge = getAndroidBridge();
  if (bridge?.requestAllPermissions) {
    const wait = waitForAndroidPermissionEvent();
    bridge.requestAllPermissions();
    await wait;
    return getPermissionStatuses();
  }

  // On Desktop / Web, prompt cleanly for Notifications + Mic/Audio enumeration access
  const current = await getPermissionStatuses();
  if (current.notifications === 'prompt') {
    await requestSinglePermission('notifications');
  }
  if (current.microphone === 'prompt') {
    await requestSinglePermission('microphone');
  }
  if (current.camera === 'prompt') {
    await requestSinglePermission('camera');
  }
  return getPermissionStatuses();
}

export async function primeStartupPermissions(role: 'pc' | 'mobile'): Promise<void> {
  const bridge = getAndroidBridge();
  if (bridge?.requestAllPermissions) {
    // MainActivity.onCreate already triggers startup OS permissions; re-check cleanly
    const statuses = await getPermissionStatuses();
    if (statuses.camera !== 'granted' && statuses.camera !== 'permanently_denied') {
      bridge.requestAllPermissions();
    }
    return;
  }

  // On Desktop/Web: prompt non-intrusively once on first entry for Notifications so alerts work
  if (role === 'pc') {
    try {
      if (sessionStorage.getItem(DESKTOP_STARTUP_PROMPTED_KEY) === '1') return;
      sessionStorage.setItem(DESKTOP_STARTUP_PROMPTED_KEY, '1');
    } catch {
      // Ignore
    }
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      try {
        await Notification.requestPermission();
      } catch {
        // Ignore
      }
    }
  }
}

export function openNativeAppSettings(): boolean {
  const bridge = getAndroidBridge();
  if (bridge?.openAppSettings) {
    bridge.openAppSettings();
    return true;
  }
  return false;
}

export function useAppPermissions() {
  const [statuses, setStatuses] = useState<PermissionStatusMap>({
    camera: 'prompt',
    microphone: 'prompt',
    media: 'prompt',
    notifications: 'prompt',
  });

  const refresh = useCallback(async () => {
    const next = await getPermissionStatuses();
    setStatuses(next);
    return next;
  }, []);

  useEffect(() => {
    void refresh();
    const onChanged = () => {
      void refresh();
    };
    window.addEventListener('ad-rusty-permissions-changed', onChanged);
    window.addEventListener('focus', onChanged);
    document.addEventListener('visibilitychange', onChanged);
    return () => {
      window.removeEventListener('ad-rusty-permissions-changed', onChanged);
      window.removeEventListener('focus', onChanged);
      document.removeEventListener('visibilitychange', onChanged);
    };
  }, [refresh]);

  const request = useCallback(
    async (key: PermissionKey) => {
      const result = await requestSinglePermission(key);
      await refresh();
      return result;
    },
    [refresh]
  );

  const requestAll = useCallback(async () => {
    const next = await requestAllMissingPermissions();
    setStatuses(next);
    return next;
  }, []);

  return {
    statuses,
    refresh,
    request,
    requestAll,
    openSettings: openNativeAppSettings,
    isNativeAndroid: hasAndroidPermissionBridge(),
  };
}

const BIOMETRIC_LOCK_STORAGE_KEY = 'ad_rusty_biometric_app_lock_v1';
const WEBAUTHN_CRED_ID_KEY = 'ad_rusty_webauthn_cred_v1';

export type BiometricCapability = 'native' | 'webauthn' | 'needs_apk_update' | 'unavailable';

export function getBiometricCapability(): BiometricCapability {
  const bridge = getAndroidNativeBridge();
  if (bridge) {
    if (typeof bridge.authenticateBiometric === 'function') {
      return 'native';
    }
    return 'needs_apk_update';
  }
  if (
    typeof window !== 'undefined' &&
    window.isSecureContext &&
    typeof window.PublicKeyCredential !== 'undefined'
  ) {
    return 'webauthn';
  }
  return 'unavailable';
}

export function checkBiometricAvailable(): boolean {
  const cap = getBiometricCapability();
  if (cap === 'native') {
    const bridge = getAndroidNativeBridge();
    try {
      if (bridge?.isBiometricAvailable && Boolean(bridge.isBiometricAvailable())) return true;
      // On OEM Android builds where BiometricManager misreports hardware, still allow native BiometricPrompt + Keyguard
      return typeof bridge?.authenticateBiometric === 'function';
    } catch {
      return typeof bridge?.authenticateBiometric === 'function';
    }
  }
  return cap === 'webauthn';
}

export function getBiometricAppLockEnabled(): boolean {
  const bridge = getAndroidNativeBridge();
  if (bridge?.isAppLockEnabled) {
    try {
      return Boolean(bridge.isAppLockEnabled());
    } catch {
      // Fall through to localStorage
    }
  }
  try {
    return localStorage.getItem(BIOMETRIC_LOCK_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export type AppLockTriggerMode = 'cold_only' | 'screen_lock' | 'always';
const BIOMETRIC_LOCK_MODE_KEY = 'ad_rusty_biometric_lock_mode_v1';

export function getAppLockTriggerMode(): AppLockTriggerMode {
  const bridge = getAndroidNativeBridge();
  if (bridge?.getAppLockMode) {
    try {
      const m = String(bridge.getAppLockMode() || '');
      if (m === 'cold_only' || m === 'screen_lock' || m === 'always') {
        return m;
      }
    } catch {
      // Fall through
    }
  }
  try {
    const saved = localStorage.getItem(BIOMETRIC_LOCK_MODE_KEY);
    if (saved === 'cold_only' || saved === 'screen_lock' || saved === 'always') {
      return saved;
    }
  } catch {
    // Ignore
  }
  return 'cold_only';
}

export function setAppLockTriggerMode(mode: AppLockTriggerMode): void {
  try {
    localStorage.setItem(BIOMETRIC_LOCK_MODE_KEY, mode);
  } catch {
    // Ignore
  }
  const bridge = getAndroidNativeBridge();
  try {
    bridge?.setAppLockMode?.(mode);
  } catch {
    // Ignore
  }
}

export function setBiometricAppLockEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(BIOMETRIC_LOCK_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage error
  }
  const bridge = getAndroidNativeBridge();
  try {
    bridge?.setAppLockEnabled?.(enabled);
  } catch {
    // Ignore
  }
}

async function promptWebAuthnPlatformBiometric(): Promise<{
  ok: boolean;
  error?: string;
  unavailable?: boolean;
}> {
  try {
    if (
      typeof window === 'undefined' ||
      !window.isSecureContext ||
      !window.PublicKeyCredential?.isUserVerifyingPlatformAuthenticatorAvailable
    ) {
      return { ok: false, unavailable: true, error: 'Platform biometrics unavailable in browser' };
    }
    const available = await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    if (!available) {
      return { ok: false, unavailable: true, error: 'No platform biometric sensor available' };
    }
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    const savedId = localStorage.getItem(WEBAUTHN_CRED_ID_KEY);
    if (savedId) {
      const bin = atob(savedId);
      const idBytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) idBytes[i] = bin.charCodeAt(i);
      const assertion = await navigator.credentials.get({
        publicKey: {
          challenge,
          allowCredentials: [{ id: idBytes, type: 'public-key', transports: ['internal'] }],
          userVerification: 'required',
          timeout: 45000,
        },
      });
      return { ok: Boolean(assertion) };
    }
    const userId = crypto.getRandomValues(new Uint8Array(16));
    const cred = (await navigator.credentials.create({
      publicKey: {
        challenge,
        rp: { name: 'AD Rusty' },
        user: { id: userId, name: 'adrusty-device', displayName: 'AD Rusty Device' },
        pubKeyCredParams: [
          { alg: -7, type: 'public-key' },
          { alg: -257, type: 'public-key' },
        ],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          userVerification: 'required',
        },
        timeout: 45000,
      },
    })) as PublicKeyCredential | null;
    if (cred?.rawId) {
      const arr = new Uint8Array(cred.rawId);
      let s = '';
      for (let i = 0; i < arr.length; i++) s += String.fromCharCode(arr[i]);
      try {
        localStorage.setItem(WEBAUTHN_CRED_ID_KEY, btoa(s));
      } catch {
        // Ignore storage error
      }
      return { ok: true };
    }
    return { ok: false, error: 'Verification cancelled' };
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    if (name === 'NotAllowedError' || name === 'AbortError') {
      return { ok: false, error: 'Verification cancelled' };
    }
    return { ok: false, unavailable: true, error: 'Device biometrics unavailable here' };
  }
}

export function promptNativeBiometric(
  title: string,
  subtitle = 'Verify with your fingerprint or screen lock'
): Promise<{ ok: boolean; error?: string; unavailable?: boolean }> {
  const bridge = getAndroidNativeBridge();
  if (!bridge?.authenticateBiometric) {
    if (bridge) {
      return Promise.resolve({
        ok: false,
        unavailable: true,
        error: 'Install the latest AD Rusty Android APK update to enable native Fingerprint Lock.',
      });
    }
    return promptWebAuthnPlatformBiometric();
  }
  const requestId = `bio-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return new Promise((resolve) => {
    let settled = false;
    const cleanup = () => {
      window.removeEventListener('ad-rusty-biometric-result', onResult as EventListener);
      window.clearTimeout(timer);
    };
    const onResult = (evt: Event) => {
      const detail = (evt as CustomEvent<{ requestId?: string; ok?: boolean; error?: string }>)
        .detail;
      if (!detail || (detail.requestId && detail.requestId !== requestId)) return;
      if (settled) return;
      settled = true;
      cleanup();
      resolve({ ok: Boolean(detail.ok), error: detail.error });
    };
    window.addEventListener('ad-rusty-biometric-result', onResult as EventListener);
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({ ok: false, error: 'Verification timed out' });
    }, 45000);
    try {
      bridge.authenticateBiometric?.(requestId, title, subtitle);
    } catch {
      if (!settled) {
        settled = true;
        cleanup();
        resolve({ ok: false, unavailable: true, error: 'Biometric prompt failed' });
      }
    }
  });
}

export function getAndroidRemoteKeyboardStatus(): {
  available: boolean;
  enabled: boolean;
  selected: boolean;
} {
  const bridge = getAndroidNativeBridge();
  if (!bridge?.isRemoteKeyboardEnabled) {
    return { available: false, enabled: false, selected: false };
  }
  try {
    return {
      available: true,
      enabled: Boolean(bridge.isRemoteKeyboardEnabled()),
      selected: Boolean(bridge.isRemoteKeyboardSelected?.()),
    };
  } catch {
    return { available: true, enabled: false, selected: false };
  }
}

export function openAndroidKeyboardSettings(): void {
  try {
    getAndroidNativeBridge()?.openKeyboardSettings?.();
  } catch {
    // Ignore
  }
}

export function showAndroidKeyboardPicker(): void {
  try {
    getAndroidNativeBridge()?.showKeyboardPicker?.();
  } catch {
    // Ignore
  }
}

export function syncAndroidRemoteKeyboardEndpoint(
  origin: string,
  roomId: string,
  token: string
): void {
  try {
    getAndroidNativeBridge()?.setRemoteKeyboardEndpoint?.(origin, roomId, token);
  } catch {
    // Ignore on older APKs or web
  }
}

export function isAndroidAccessibilityEnabled(): boolean {
  const bridge = getAndroidNativeBridge();
  if (!bridge?.isAccessibilityControlEnabled) return false;
  try {
    return Boolean(bridge.isAccessibilityControlEnabled());
  } catch {
    return false;
  }
}

export function hasAndroidAccessibilityBridge(): boolean {
  return typeof getAndroidNativeBridge()?.openAccessibilitySettings === 'function';
}

export function openAndroidAccessibilitySettings(): void {
  try {
    getAndroidNativeBridge()?.openAccessibilitySettings?.();
  } catch {
    // Ignore
  }
}

export function dispatchAndroidRemoteTouch(
  xRatio: number,
  yRatio: number,
  kind: string,
  scrollY = 0
): boolean {
  const bridge = getAndroidNativeBridge();
  if (!bridge?.dispatchRemoteTouch) return false;
  try {
    return Boolean(bridge.dispatchRemoteTouch(xRatio, yRatio, kind, scrollY));
  } catch {
    return false;
  }
}

export function dispatchAndroidRemoteSwipe(
  x1Ratio: number,
  y1Ratio: number,
  x2Ratio: number,
  y2Ratio: number,
  durationMs = 180
): boolean {
  const bridge = getAndroidNativeBridge();
  if (bridge?.dispatchRemoteSwipe) {
    try {
      return Boolean(bridge.dispatchRemoteSwipe(x1Ratio, y1Ratio, x2Ratio, y2Ratio, durationMs));
    } catch {
      return false;
    }
  }
  // Fallback for older APKs: convert vertical swipe into scroll gesture
  const dy = y2Ratio - y1Ratio;
  if (Math.abs(dy) > 0.04) {
    return dispatchAndroidRemoteTouch(x1Ratio, y1Ratio, 'scroll', -dy * 600);
  }
  return dispatchAndroidRemoteTouch(x1Ratio, y1Ratio, 'click', 0);
}

export function commitRemoteKeyboardToAndroid(ev: KeyboardEventPayload): boolean {
  const bridge = getAndroidNativeBridge();
  if (!bridge?.sendRemoteKeyInput) return false;
  try {
    return Boolean(
      bridge.sendRemoteKeyInput(
        ev.action || 'text',
        ev.text || '',
        ev.key || '',
        ev.deleteCount ?? 0,
        ev.timestamp ?? Date.now()
      )
    );
  } catch {
    try {
      // Backwards compatibility with older 4-arg APK bridge
      return Boolean(
        (bridge.sendRemoteKeyInput as unknown as (a: string, t: string, k: string, d: number) => boolean)(
          ev.action || 'text',
          ev.text || '',
          ev.key || '',
          ev.deleteCount ?? 0
        )
      );
    } catch {
      return false;
    }
  }
}

export function openAndroidAppInfoSettings(): void {
  const bridge = getAndroidNativeBridge();
  try {
    if (bridge?.openAppInfoSettings) {
      bridge.openAppInfoSettings();
      return;
    }
    bridge?.openAppSettings?.();
  } catch {
    // Ignore
  }
}

export function setAndroidMirrorQuality(preset: 'smooth' | 'balanced' | 'crisp'): void {
  const bridge = getAndroidNativeBridge();
  try {
    bridge?.setMirrorQuality?.(preset);
  } catch {
    // Ignore
  }
}

export function scanAndroidDeviceBoost<T = unknown>(): T | null {
  const bridge = getAndroidNativeBridge();
  if (!bridge?.scanDeviceBoost) return null;
  try {
    const raw = bridge.scanDeviceBoost();
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function runAndroidDeviceBoostClean<T = unknown>(categories: string[]): T | null {
  const bridge = getAndroidNativeBridge();
  if (!bridge?.runDeviceBoostClean) return null;
  try {
    const raw = bridge.runDeviceBoostClean(JSON.stringify(categories));
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function getAndroidRealDeviceName(): string {
  const bridge = getAndroidNativeBridge();
  if (!bridge?.getDeviceName) return '';
  try {
    return String(bridge.getDeviceName() || '').trim().slice(0, 42);
  } catch {
    return '';
  }
}

export function getAndroidDeviceTelemetry(): PeerDeviceTelemetry | null {
  const bridge = getAndroidNativeBridge();
  if (!bridge?.getDeviceTelemetryJson) return null;
  try {
    const raw = bridge.getDeviceTelemetryJson();
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PeerDeviceTelemetry;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export function executeAndroidDeviceControl(
  command: DeviceControlCommand
): PeerDeviceTelemetry | null {
  const bridge = getAndroidNativeBridge();
  if (!bridge?.executeDeviceControl) return null;
  try {
    const raw = bridge.executeDeviceControl(JSON.stringify(command));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PeerDeviceTelemetry;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export function setAndroidBackgroundKeepAlive(enabled: boolean, peerName = 'PC'): void {
  const bridge = getAndroidNativeBridge();
  if (!bridge?.setBackgroundKeepAlive) return;
  try {
    bridge.setBackgroundKeepAlive(Boolean(enabled), peerName || 'PC');
  } catch {
    // Ignore
  }
}



