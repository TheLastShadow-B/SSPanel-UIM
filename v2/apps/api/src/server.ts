import { getRequestListener } from '@hono/node-server';
import { createServer, type Server } from 'node:http';
import type { App } from './app.ts';
import { ProblemError, problemResponse } from './errors/problem.ts';
import { newRequestId } from './log/request-id.ts';
import type { Services } from './services.ts';

/** How long requests that are running may take to finish when the server stops. */
const patienceMs = 10_000;

export function createHttpServer(app: App, { clock, log }: Services): Server {
  const listener = getRequestListener((request, env) => app.fetch(request, env), {
    // a request that cannot even be handed to the application, such as one without a usable address
    errorHandler: () => {
      const requestId = newRequestId(clock);
      log.info({ requestId, method: null, route: null, status: 400, ms: 0 }, 'request');
      return problemResponse(new ProblemError('invalid_request'), requestId);
    },
  });
  return createServer((incoming, outgoing) => {
    void listener(incoming, outgoing);
  });
}

export function listen(server: Server, { host, port }: { host: string; port: number }): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      const address = server.address();
      resolve(typeof address === 'object' && address !== null ? address.port : port);
    });
  });
}

/** Takes no new requests, lets the running ones finish, and closes what is still open after some seconds. */
export async function stop(server: Server): Promise<void> {
  const closed = new Promise<void>((resolve) =>
    server.close(() => {
      resolve();
    }),
  );
  // a connection that is kept alive becomes idle only once its last answer is out
  const idle = setInterval(() => {
    server.closeIdleConnections();
  }, 100);
  const late = setTimeout(() => {
    server.closeAllConnections();
  }, patienceMs);
  await closed;
  clearInterval(idle);
  clearTimeout(late);
}
