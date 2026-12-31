import type { PageEntry } from '../shell/start.tsx';

/** Every page of this app, one line each. */
export const pages: readonly PageEntry[] = [
  { path: '/', load: () => import('./pages/home.tsx') },
  { path: '/lines', load: () => import('./pages/lines.tsx') },
  { path: '/billing', load: () => import('./pages/billing.tsx') },
  { path: '/help', load: () => import('./pages/help.tsx') },
];
