import './app.css';
import { startApp } from '../../src/shell/start.tsx';
import { adminApp } from '../../src/admin/app.tsx';
import { fakeSession } from '../shared/fake.ts';
import { addNodes } from './fake-nodes.ts';

addNodes();

/** The whole app, with pages of made-up data next to its own. Only the checks build this. */
startApp(
  {
    ...adminApp,
    pages: [
      ...adminApp.pages,
      { path: '/sample', load: () => import('./components.tsx') },
      { path: '/nodes/sample', load: () => import('./nodes.tsx') },
      { path: '/nodes/many', load: () => import('./many.tsx') },
    ],
  },
  fakeSession,
);
