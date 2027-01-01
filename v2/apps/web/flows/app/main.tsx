import './app.css';
import { customerApp } from '../../src/customer/app.tsx';
import { browser } from '../../src/session/browser.ts';
import { createSession } from '../../src/session/session.ts';
import { startApp } from '../../src/shell/start.tsx';

/** The customers' app as it is delivered, with one page more. Only the flows open it. */
startApp(
  { ...customerApp, pages: [...customerApp.pages, { path: '/example', load: () => import('./example.tsx') }] },
  createSession(browser()),
);
