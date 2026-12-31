import './app.css';
import type { ReactNode } from 'react';
import { startApp } from '../../src/shell/start.tsx';
import { customerApp, Shell } from '../../src/customer/app.tsx';
import { AccountMenu } from '../shared/account-menu.tsx';
import { fakeApi } from '../shared/fake.ts';

function SampleShell({ children }: { readonly children: ReactNode }) {
  return <Shell account={<AccountMenu />}>{children}</Shell>;
}

/** The whole app, with pages of made-up data next to its own. Only the checks build this. */
startApp({
  ...customerApp,
  Shell: SampleShell,
  api: fakeApi,
  pages: [
    ...customerApp.pages.filter(({ path }) => path !== '/'),
    { path: '/', load: () => import('./home.tsx') },
    { path: '/sample', load: () => import('./components.tsx') },
  ],
});
