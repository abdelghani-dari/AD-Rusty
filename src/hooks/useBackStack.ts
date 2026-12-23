import { useEffect, useRef } from 'react';

type BackHandlerEntry = {
  id: number;
  handler: () => void;
};

interface CapacitorAppPlugin {
  addListener?: (
    eventName: 'backButton',
    cb: (data: { canGoBack: boolean }) => void
  ) => Promise<{ remove: () => Promise<void> }> | { remove: () => void };
  exitApp?: () => Promise<void> | void;
}

interface CapacitorWindow extends Window {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    Plugins?: {
      App?: CapacitorAppPlugin;
    };
  };
}

let nextEntryId = 1;
const stack: BackHandlerEntry[] = [];
let rootHandler: (() => void) | null = null;
let listenersAttached = false;
let lastHandledBackTs = 0;

export function isNativeCapacitorApp(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as CapacitorWindow).Capacitor;
  if (!cap) return false;
  return typeof cap.isNativePlatform === 'function' ? cap.isNativePlatform() : true;
}

export function exitNativeApp(): void {
  if (typeof window === 'undefined') return;
  try {
    (window as CapacitorWindow).Capacitor?.Plugins?.App?.exitApp?.();
  } catch {
    // Ignore outside native shell
  }
}

function dispatchBackAction(source: 'capacitor' | 'popstate' | 'escape'): boolean {
  const now = performance.now();
  // Prevent native backButton + browser popstate double-firing within 80ms
  if (source !== 'escape' && now - lastHandledBackTs < 80) {
    return true;
  }
  lastHandledBackTs = now;

  if (stack.length > 0) {
    const top = stack.pop();
    if (top) {
      top.handler();
      return true;
    }
  }

  if (source !== 'escape' && rootHandler) {
    rootHandler();
    return true;
  }

  return false;
}

function ensureGlobalBackListeners() {
  if (listenersAttached || typeof window === 'undefined') return;
  listenersAttached = true;

  // 1. Native Android Capacitor hardware/gesture Back button
  const appPlugin = (window as CapacitorWindow).Capacitor?.Plugins?.App;
  if (appPlugin?.addListener) {
    try {
      void appPlugin.addListener('backButton', () => {
        dispatchBackAction('capacitor');
      });
    } catch {
      // Ignore if plugin unavailable
    }
  }

  // 2. Mobile browser / PWA history popstate Back
  window.addEventListener('popstate', () => {
    dispatchBackAction('popstate');
  });

  // 3. Desktop Escape key dismisses active modals/sheets/lightboxes/edit overlays
  window.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return;
    if (stack.length > 0) {
      e.preventDefault();
      dispatchBackAction('escape');
    }
  });
}

/**
 * Registers an overlay (Edit Mode, Bottom Sheet, Lightbox, Fullscreen Mirror/PiP, QR Scanner,
 * Search, Multi-Select, etc.) on the unified LIFO Back stack so Android Back / browser Back /
 * Desktop Escape always dismisses the topmost layer instead of leaving the view or closing the app.
 */
export function useBackHandler(active: boolean, onBack: () => void): void {
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  useEffect(() => {
    if (!active || typeof window === 'undefined') return;
    ensureGlobalBackListeners();

    const id = nextEntryId++;
    const entry: BackHandlerEntry = {
      id,
      handler: () => onBackRef.current(),
    };
    stack.push(entry);

    // Push a lightweight sentinel history entry for non-native browser Back compatibility
    if (!isNativeCapacitorApp()) {
      try {
        window.history.pushState({ adRustyOverlayId: id }, '');
      } catch {
        // Ignore restricted history environments
      }
    }

    return () => {
      const idx = stack.findIndex((item) => item.id === id);
      if (idx !== -1) {
        stack.splice(idx, 1);
      }
    };
  }, [active]);
}

/**
 * Registers the root navigation handler (Tool -> Home -> Double-Back Exit)
 * invoked ONLY when no overlay on the LIFO stack consumed the Back event.
 */
export function useRootBackHandler(onRootBack: () => void): void {
  const ref = useRef(onRootBack);
  ref.current = onRootBack;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    ensureGlobalBackListeners();

    const wrapped = () => ref.current();
    rootHandler = wrapped;

    if (!isNativeCapacitorApp()) {
      try {
        window.history.replaceState({ adRustyGuard: 'root' }, '');
        window.history.pushState({ adRustyGuard: 'home' }, '');
      } catch {
        // Ignore
      }
    }

    return () => {
      if (rootHandler === wrapped) {
        rootHandler = null;
      }
    };
  }, []);
}

/**
 * Allows shells to check if any overlay currently owns the Back button.
 */
export function hasActiveOverlayBackHandler(): boolean {
  return stack.length > 0;
}
