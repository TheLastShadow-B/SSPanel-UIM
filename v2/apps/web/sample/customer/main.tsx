import './app.css';
import { startApp } from '../../src/shell/start.tsx';
import { customerApp } from '../../src/customer/app.tsx';
import { fakeSession } from '../shared/fake.ts';

/** The whole app, with pages of made-up data next to its own. Only the checks build this. */
startApp(
  {
    ...customerApp,
    pages: [
      ...customerApp.pages.filter(({ path }) => path !== '/'),
      { path: '/', load: () => import('./home.tsx') },
      { path: '/sample', load: () => import('./components.tsx') },
    ],
  },
  fakeSession,
);
