import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createServer as createTlsServer } from 'node:tls';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { borrowedName } from './nodes.ts';

export const targetPort = 8080;
/** The address of the small server. XrayR lets nobody reach private addresses, so it is known to it by one that is none. */
export const targetName = 'target.example.com';
/** The same server, under a name that a rule forbids. */
export const forbiddenName = 'forbidden.example.com';

/** ::ffff:192.0.2.1 is how a socket for both kinds of address writes 192.0.2.1. */
export const plainAddress = (address = ''): string => address.replace(/^::ffff:(?=\d+\.)/, '');

const piece = Buffer.alloc(64 * 1024, 'x');

async function send(response: ServerResponse, bytes: number): Promise<void> {
  for (let left = bytes; left > 0; left -= piece.length) {
    if (!response.write(left >= piece.length ? piece : piece.subarray(0, left))) await once(response, 'drain');
    if (response.destroyed) return;
  }
  response.end();
}

async function receive(request: IncomingMessage): Promise<number> {
  let bytes = 0;
  for await (const part of request) if (part instanceof Buffer) bytes += part.length;
  return bytes;
}

/** POST /<n>: takes what is sent, and answers with n bytes, how many it got, and from whom. */
async function answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const got = await receive(request);
  const bytes = Number(/^\/(\d+)$/.exec(request.url ?? '')?.[1] ?? 0);
  response.writeHead(200, {
    'content-length': bytes,
    'x-got': got,
    'x-from': plainAddress(request.socket.remoteAddress),
  });
  await send(response, bytes);
}

/** The small server that everybody fetches from, and the website that REALITY borrows. */
export async function startTargets(certificate: { readonly key: string; readonly cert: string }): Promise<void> {
  const server = createServer((request, response) => {
    answer(request, response).catch(() => response.destroy());
  });
  const website = createTlsServer(
    {
      key: readFileSync(certificate.key),
      cert: readFileSync(certificate.cert),
      minVersion: 'TLSv1.3',
      ALPNProtocols: ['h2', 'http/1.1'],
    },
    (socket) => socket.on('error', () => socket.destroy()),
  );
  website.on('tlsClientError', (_, socket) => socket.destroy());
  server.listen(targetPort, '::');
  website.listen(443, '::');
  await Promise.all([once(server, 'listening'), once(website, 'listening')]);
  console.log(`the small server and ${borrowedName} are there`);
}
