import type { PageEntry } from '../shell/start.tsx';

/** Every page of this app, one line each. */
export const pages: readonly PageEntry[] = [
  { path: '/', load: () => import('./pages/today.tsx') },
  { path: '/nodes', load: () => import('./pages/nodes.tsx') },
  { path: '/customers', load: () => import('./pages/customers.tsx') },
  { path: '/sales', load: () => import('./pages/sales.tsx') },
  { path: '/support', load: () => import('./pages/support.tsx') },
  { path: '/records', load: () => import('./pages/records.tsx') },
  { path: '/settings', load: () => import('./pages/settings.tsx') },
];
