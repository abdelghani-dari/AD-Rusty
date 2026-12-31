import React, { Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';

const isLocalOrNativeShell = (() => {
  if (import.meta.env.DEV) return true;
  if (typeof window === 'undefined') return false;
  const w = window as unknown as {
    __TAURI__?: unknown;
    __TAURI_INTERNALS__?: unknown;
    AdRustyAndroid?: unknown;
    Capacitor?: { isNativePlatform?: () => boolean };
  };
  const h = window.location.hostname;
  return (
    Boolean(w.__TAURI__ || w.__TAURI_INTERNALS__ || w.AdRustyAndroid) ||
    Boolean(w.Capacitor?.isNativePlatform?.()) ||
    window.location.search.includes('native_app=desktop') ||
    h === '127.0.0.1' ||
    h === 'localhost'
  );
})();

if (isLocalOrNativeShell && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  navigator.serviceWorker
    .getRegistrations()
    .then((regs) => {
      for (const reg of regs) {
        void reg.unregister();
      }
    })
    .catch(() => {});
  if (typeof caches !== 'undefined') {
    caches
      .keys()
      .then((keys) => {
        for (const key of keys) {
          void caches.delete(key);
        }
      })
      .catch(() => {});
  }
}

const rootEl = document.getElementById('root')!;

// Build-time variant branch: when VITE_APP_VARIANT=lite, Vite tree-shakes the entire
// full AD Rusty companion shell out of the AD-Lite bundle for minimal size & instant startup.
if (import.meta.env.VITE_APP_VARIANT === 'lite') {
  const LiteApp = React.lazy(() => import('./LiteApp'));
  createRoot(rootEl).render(
    <Suspense fallback={<div className="h-[100dvh] w-full bg-[#08080C]" />}>
      <LiteApp />
    </Suspense>
  );
} else {
  const isLitePreview =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('app') === 'lite';

  if (isLitePreview) {
    const LiteApp = React.lazy(() => import('./LiteApp'));
    createRoot(rootEl).render(
      <Suspense fallback={<div className="h-[100dvh] w-full bg-[#08080C]" />}>
        <LiteApp />
      </Suspense>
    );
  } else {
    const FullApp = React.lazy(() => import('./App'));
    createRoot(rootEl).render(
      <Suspense fallback={<div className="h-[100dvh] w-full bg-[#08080C]" />}>
        <FullApp />
      </Suspense>
    );
  }
}
