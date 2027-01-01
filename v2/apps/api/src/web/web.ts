import { resolve } from 'node:path';
import { createStaticHandler } from '@panel/web/server/static.ts';

/** The folder of the web apps cannot be used. The message says what is missing. */
export class WebFolderError extends Error {
  override readonly name = 'WebFolderError';
}

/** Answers a request for a page or a file of a web app, and names the app for the log. */
export type Web = (request: Request) => Promise<{ readonly route: string; readonly response: Response }>;

/**
 * Reads the built apps, the customers' from `customer/` and the operator's from `admin/`, once. `name` is asked for
 * every page, so a new name of the panel is there without a restart.
 */
export async function createWeb(folder: string, name: () => Promise<string>): Promise<Web> {
  const site = async (app: string, base: string): ReturnType<typeof createStaticHandler> => {
    try {
      return await createStaticHandler({ directory: resolve(folder, app), base, name });
    } catch {
      throw new WebFolderError(`must be a folder with the built web apps; ${app}/index.html cannot be read`);
    }
  };
  // one after the other, so that the message names the same app every time when both are missing
  const customer = await site('customer', '/');
  const admin = await site('admin', '/admin/');
  return async (request) => {
    const { pathname } = new URL(request.url);
    return pathname === '/admin' || pathname.startsWith('/admin/')
      ? { route: '/admin/*', response: await admin(request) }
      : { route: '/*', response: await customer(request) };
  };
}
