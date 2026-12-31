import { resolve } from 'node:path';
import { createStaticHandler } from '@panel/web/server/static.ts';

/** The folder of the web apps cannot be used. The message says what is missing. */
export class WebFolderError extends Error {
  override readonly name = 'WebFolderError';
}

/** Answers a request for a page or a file of a web app, and names the app for the log. */
export type Web = (request: Request) => { readonly route: string; readonly response: Response };

/** What the title of a page says until the name of the panel is a setting in the database. */
const panelName = 'Panel';

/** Reads the built apps, the customers' from `customer/` and the operator's from `admin/`, once. */
export async function createWeb(folder: string): Promise<Web> {
  const site = async (name: string, base: string): ReturnType<typeof createStaticHandler> => {
    try {
      return await createStaticHandler({ directory: resolve(folder, name), base, name: panelName });
    } catch {
      throw new WebFolderError(`must be a folder with the built web apps; ${name}/index.html cannot be read`);
    }
  };
  // one after the other, so that the message names the same app every time when both are missing
  const customer = await site('customer', '/');
  const admin = await site('admin', '/admin/');
  return (request) => {
    const { pathname } = new URL(request.url);
    return pathname === '/admin' || pathname.startsWith('/admin/')
      ? { route: '/admin/*', response: admin(request) }
      : { route: '/*', response: customer(request) };
  };
}
