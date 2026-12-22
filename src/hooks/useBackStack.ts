import { useEffect, useRef } from 'react';

type BackHandlerEntry = {
  id: number;
  handler: () => void;
};

let nextEntryId = 1;
const stack: BackHandlerEntry[] = [];
let listenerAttached = false;

function ensurePopStateListener() {
  if (listenerAttached || typeof window === 'undefined') return;
  listenerAttached = true;

  window.addEventListener('popstate', () => {
    if (stack.length > 0) {
      const top = stack.pop();
      if (top) {
        top.handler();
      }
    }
  });
}

/**
 * Registers an overlay (Bottom Sheet, Lightbox, Fullscreen Mirror, Search, Edit Mode, etc.)
 * on a global LIFO hardware-Back stack so Android/browser Back always dismisses the
 * topmost overlay first rather than exiting the current view or jumping to Home.
 */
export function useBackHandler(active: boolean, onBack: () => void): void {
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  useEffect(() => {
    if (!active || typeof window === 'undefined') return;
    ensurePopStateListener();

    const id = nextEntryId++;
    const entry: BackHandlerEntry = {
      id,
      handler: () => onBackRef.current(),
    };
    stack.push(entry);

    // Push a lightweight sentinel history entry for this overlay
    try {
      window.history.pushState({ adRustyOverlayId: id }, '');
    } catch {
      // Ignore restricted history environments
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
 * Allows root navigation shell to check if an overlay already consumed the popstate event.
 */
export function hasActiveOverlayBackHandler(): boolean {
  return stack.length > 0;
}
