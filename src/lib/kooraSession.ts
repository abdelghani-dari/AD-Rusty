import { getInstalledAppVersion } from './appVersion';

export type KooraSessionSubTab = 'channels' | 'matches';

export interface KooraSessionState {
  version: string;
  subTab: KooraSessionSubTab;
  hasDesktopSelection: boolean;
  desktopSelectionKind: 'match' | 'channel' | null;
  selectedMatchId: string | null;
  selectedChannelId: string | null;
  mobileDetailOpen: boolean;
  mobileDetailKind: 'match' | 'channel' | null;
}

const KOORA_SESSION_KEY = 'ad_rusty_koora_session_v1';

let memorySession: KooraSessionState | null = null;

function isNativeAppContext(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  const isDesktopNative =
    params.get('native_app') === 'desktop' ||
    '__TAURI_INTERNALS__' in window ||
    '__TAURI__' in window;
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  const isMobileNative = Boolean(cap?.isNativePlatform?.()) || params.get('native_app') === 'android';
  return isDesktopNative || isMobileNative;
}

function buildDefaultSession(): KooraSessionState {
  return {
    version: getInstalledAppVersion(),
    subTab: isNativeAppContext() ? 'channels' : 'matches',
    hasDesktopSelection: false,
    desktopSelectionKind: null,
    selectedMatchId: null,
    selectedChannelId: null,
    mobileDetailOpen: false,
    mobileDetailKind: null,
  };
}

export function readKooraSession(): KooraSessionState {
  const currentVersion = getInstalledAppVersion();
  if (memorySession && memorySession.version === currentVersion) {
    return memorySession;
  }

  try {
    const raw = sessionStorage.getItem(KOORA_SESSION_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<KooraSessionState>;
      if (parsed && parsed.version === currentVersion) {
        const hydrated: KooraSessionState = {
          version: currentVersion,
          subTab: parsed.subTab === 'channels' ? 'channels' : 'matches',
          hasDesktopSelection: Boolean(parsed.hasDesktopSelection),
          desktopSelectionKind:
            parsed.desktopSelectionKind === 'match' || parsed.desktopSelectionKind === 'channel'
              ? parsed.desktopSelectionKind
              : null,
          selectedMatchId: typeof parsed.selectedMatchId === 'string' ? parsed.selectedMatchId : null,
          selectedChannelId:
            typeof parsed.selectedChannelId === 'string' ? parsed.selectedChannelId : null,
          mobileDetailOpen: Boolean(parsed.mobileDetailOpen),
          mobileDetailKind:
            parsed.mobileDetailKind === 'match' || parsed.mobileDetailKind === 'channel'
              ? parsed.mobileDetailKind
              : null,
        };
        memorySession = hydrated;
        return hydrated;
      }
    }
  } catch {
    // Ignore storage unavailability
  }

  const fresh = buildDefaultSession();
  memorySession = fresh;
  return fresh;
}

export function patchKooraSession(patch: Partial<Omit<KooraSessionState, 'version'>>): KooraSessionState {
  const next: KooraSessionState = {
    ...readKooraSession(),
    ...patch,
    version: getInstalledAppVersion(),
  };
  memorySession = next;
  try {
    sessionStorage.setItem(KOORA_SESSION_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}
