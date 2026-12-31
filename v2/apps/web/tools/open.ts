/** What the browser checks share: the built apps on a port of their own, and a browser. */
import { createServer, type Server } from 'node:http';
import { resolve } from 'node:path';
import { chromium, type Browser } from 'playwright';
import { createStaticHandler } from '../server/static.ts';
import { places, type Target } from '../vite.config.ts';

export interface Site {
  /** The address of the app, with the slash at the end. */
  readonly address: string;
  readonly close: () => void;
}

/** Serves one built app the way the panel will: through the static handler, with all its headers. */
export async function serve(target: Target, folder: string): Promise<Site> {
  const { base } = places[target];
  const handle = await createStaticHandler({ directory: resolve(folder, target), base, name: 'Example Panel' });
  const server: Server = createServer((incoming, outgoing) => {
    const headers = new Headers();
    for (const [name, value] of Object.entries(incoming.headers)) {
      if (typeof value === 'string') headers.set(name, value);
    }
    const request = new Request(`http://127.0.0.1${incoming.url ?? '/'}`, {
      method: incoming.method ?? 'GET',
      headers,
    });
    const response = handle(request);
    void response.bytes().then((body) => {
      outgoing.writeHead(response.status, Object.fromEntries(response.headers)).end(body);
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('the server has no port');
  return {
    address: `http://127.0.0.1:${address.port}${base}`,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

export const openBrowser = (): Promise<Browser> => chromium.launch();
