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
import type { ApiClient } from '../api/client.ts';
import { createQueries } from '../api/queries.ts';
import { FailedState, LoadingRows } from '../components/states.tsx';
import { Toaster } from '../components/toaster.tsx';
import { ComponentWordingProvider } from '../components/wording.ts';
import type { AppWording } from '../wording/create.ts';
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
  readonly api: ApiClient;
}

/** Addresses read like addresses: `?q=hk&state=late`, and every value is text until the page has checked it. */
const parseSearch = (search: string): Record<string, string> => Object.fromEntries(new URLSearchParams(search));

function stringifySearch(search: Record<string, unknown>): string {
  const texts = Object.entries(search).filter((entry): entry is [string, string] => typeof entry[1] === 'string');
  // a comma is allowed in an address, and "late,offline" is easier to read than "late%2Coffline"
  const text = new URLSearchParams(texts).toString().replaceAll('%2C', ',');
  return text === '' ? '' : `?${text}`;
}

export function startApp<Wording extends AppWording>({
  wording,
  WordingContext,
  Shell,
  pages,
  api,
}: AppDefinition<Wording>): void {
  const { shell } = wording;
  const rootRoute = createRootRoute({
    component: () => (
      <Shell>
        <Outlet />
      </Shell>
    ),
    notFoundComponent: () => <PageHeader title={shell.noPage} summary={shell.noPageHelp} />,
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
  const root = document.getElementById('root');
  if (!root) throw new Error('the page has no element "root"');
  createRoot(root).render(
    <StrictMode>
      <CSPProvider disableStyleElements>
        <WordingContext value={wording}>
          <ComponentWordingProvider value={wording.components}>
            <ApiContext value={api}>
              <QueryClientProvider client={createQueries()}>
                <RouterProvider router={router} />
                <Toaster />
              </QueryClientProvider>
            </ApiContext>
          </ComponentWordingProvider>
        </WordingContext>
      </CSPProvider>
    </StrictMode>,
  );
}
