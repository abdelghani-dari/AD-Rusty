import React, { Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';

if (import.meta.env.DEV && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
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
