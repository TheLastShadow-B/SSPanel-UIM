import './app.css';
import type { ReactNode } from 'react';
import { startApp } from '../../src/shell/start.tsx';
import { adminApp, Shell } from '../../src/admin/app.tsx';
import { AccountMenu } from '../shared/account-menu.tsx';
import { fakeApi } from '../shared/fake.ts';

function SampleShell({ children }: { readonly children: ReactNode }) {
  return <Shell account={<AccountMenu />}>{children}</Shell>;
}

/** The whole app, with pages of made-up data next to its own. Only the checks build this. */
startApp({
  ...adminApp,
  Shell: SampleShell,
  api: fakeApi,
  pages: [
    ...adminApp.pages,
    { path: '/sample', load: () => import('./components.tsx') },
    { path: '/nodes/sample', load: () => import('./nodes.tsx') },
    { path: '/nodes/many', load: () => import('./many.tsx') },
  ],
});
