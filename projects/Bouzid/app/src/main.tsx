import React, { lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';

const isShop = location.pathname.startsWith('/shop') ||
  (!location.pathname.startsWith('/admin') &&
    ['bouzid.online', 'www.bouzid.online'].includes(location.hostname));

// Keep each import in its own loader so Vite preloads the correct page CSS.
const Screen = isShop
  ? lazy(() => import('./storefront'))
  : lazy(() => import('./admin'));

createRoot(document.getElementById('root')!).render(
  <Suspense fallback={<p style={{ padding: 32 }}>BOUZID · Loading…</p>}>
    <Screen />
  </Suspense>
);
