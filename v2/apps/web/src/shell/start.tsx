import { CSPProvider } from '@base-ui/react/csp-provider';
import { QueryClientProvider } from '@tanstack/react-query';
import {
  createRootRoute,
  createRoute,
  createRouter,
  lazyRouteComponent,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { StrictMode, type ComponentType, type Context, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { ApiContext } from '../api/context.ts';
import { createQueries } from '../api/queries.ts';
import { scrollKeyOf } from '../components/scroll-key.ts';
import { FailedState, LoadingRows } from '../components/states.tsx';
import { Toaster } from '../components/toaster.tsx';
import { ComponentWordingProvider } from '../components/wording.ts';
import { SessionContext } from '../session/context.ts';
import type { AppSession } from '../session/session.ts';
import type { AppWording } from '../wording/create.ts';
import { Gate, type OtherApp } from './gate.tsx';
import { AskAgain } from './late.tsx';
import { PageHeader } from './page-header.tsx';

/** One page. Its code is loaded when somebody goes there. */
export interface PageEntry {
  readonly path: string;
  readonly load: () => Promise<{ readonly Page: ComponentType }>;
}

export interface AppDefinition<Wording extends AppWording> {
  readonly wording: Wording;
  readonly WordingContext: Context<Wording | null>;
  readonly Shell: ComponentType<{ readonly children: ReactNode }>;
  readonly pages: readonly PageEntry[];
  /** Where somebody belongs who is no operator. Without it the app is for everybody. */
  readonly onlyOperators?: OtherApp;
  /** Addresses of the old panel that people still have, and where each leads now. */
  readonly moved?: Readonly<Record<string, string>>;
}

/** Addresses read like addresses: `?q=hk&state=late`, and every value is text until the page has checked it. */
const parseSearch = (search: string): Record<string, string> => Object.fromEntries(new URLSearchParams(search));

function stringifySearch(search: Record<string, unknown>): string {
  const texts = Object.entries(search).filter((entry): entry is [string, string] => typeof entry[1] === 'string');
  // a comma is allowed in an address, and "late,offline" is easier to read than "late%2Coffline"
  const text = new URLSearchParams(texts).toString().replaceAll('%2C', ',');
  return text === '' ? '' : `?${text}`;
}

export function startApp<Wording extends AppWording>(
  { wording, WordingContext, Shell, pages, onlyOperators, moved = {} }: AppDefinition<Wording>,
  session: AppSession,
): void {
  const { shell } = wording;
  const target = moved[window.location.pathname.replace(/\/$/, '')];
  if (target !== undefined) window.history.replaceState(null, '', target);

  void session.start();
  window.addEventListener('pageshow', ({ persisted }) => {
    // "back" can bring a page out of the browser's memory as it was, also after somebody has signed out
    if (persisted) void session.start();
  });

  const rootRoute = createRootRoute({
    component: () => (
      <Shell>
        <Outlet />
      </Shell>
    ),
    notFoundComponent: () => <PageHeader title={shell.noPage} />,
  });
  const routes = pages.map(({ path, load }) =>
    createRoute({ getParentRoute: () => rootRoute, path, component: lazyRouteComponent(load, 'Page') }),
  );
  const router = createRouter({
    routeTree: rootRoute.addChildren(routes),
    basepath: import.meta.env.BASE_URL,
    parseSearch,
    stringifySearch,
    defaultPreload: 'intent',
    scrollRestoration: true,
    getScrollRestorationKey: scrollKeyOf,
    defaultPendingComponent: () => <LoadingRows />,
    defaultErrorComponent: ({ error }) => (
      // the code of a page can be gone after an update of the panel; loading everything again finds the new one
      <FailedState
        title={shell.pageFailed}
        error={error}
        onRetry={() => {
          window.location.reload();
        }}
      />
    ),
  });
  router.subscribe('onBeforeNavigate', ({ pathChanged }) => {
    if (pathChanged) session.turnPage();
  });
  const root = document.getElementById('root');
  if (!root) throw new Error('the page has no element "root"');
  createRoot(root).render(
    <StrictMode>
      <CSPProvider disableStyleElements>
        <WordingContext value={wording}>
          <ComponentWordingProvider value={wording.components}>
            <SessionContext value={session}>
              <Gate wording={shell} onlyOperators={onlyOperators}>
                <ApiContext value={session.api}>
                  <QueryClientProvider client={createQueries()}>
                    <RouterProvider router={router} />
                    <AskAgain />
                    <Toaster />
                  </QueryClientProvider>
                </ApiContext>
              </Gate>
            </SessionContext>
          </ComponentWordingProvider>
        </WordingContext>
      </CSPProvider>
    </StrictMode>,
  );
}
