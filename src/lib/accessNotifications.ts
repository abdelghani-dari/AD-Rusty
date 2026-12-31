import { getAndroidNativeBridge } from './nativePermissions';

export type AccessNotificationKind = 'files' | 'mirror-request' | 'mirror' | 'pip';

interface OutsideAppAccessNotificationOptions {
  selfRole: 'pc' | 'mobile';
  kind: AccessNotificationKind;
  title: string;
  subtitle: string;
  /** Defaults to true; pass user preference if available */
  enabled?: boolean;
  /** Force sending even if the document appears focused (useful for Android background WebView) */
  forceMobile?: boolean;
}

/**
 * Dispatches an outside-the-app notification on Desktop (Tauri Dynamic Island / Toast)
 * and Android Mobile (native heads-up notification) for incoming Files, Screen Mirror,
 * Video PiP, and other remote access requests.
 */
export function notifyOutsideAppAccessRequest(opts: OutsideAppAccessNotificationOptions): void {
  if (opts.enabled === false) return;
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  const isOutside = document.hidden || !document.hasFocus();

  if (opts.selfRole === 'pc') {
    const isTauri = Boolean(
      (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__
    );
    if (!isTauri || !isOutside) return;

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
        kind: opts.kind,
        style: useIsland ? 'island' : 'toast',
        title: opts.title,
        subtitle: opts.subtitle,
        theme: document.documentElement.dataset.theme || 'slate',
        accent: document.documentElement.dataset.accent || 'blue',
      }),
    }).catch(() => {});
    return;
  }

  if (opts.selfRole === 'mobile') {
    if (!isOutside && !opts.forceMobile) return;
    try {
      getAndroidNativeBridge()?.showMessageNotification?.(opts.title, opts.subtitle, 1);
    } catch {
      // Ignore bridge error
    }
  }
}
