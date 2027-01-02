import { once } from 'node:events';
import { connect, createServer, type Socket } from 'node:net';
import type { ServerAddress } from '@panel/db';

export interface Gate {
  readonly address: { readonly host: string; readonly port: number };
  /** The database is away: every connection breaks, and so does each new one. */
  shut(): void;
  open(): void;
  close(): Promise<void>;
}

/** Stands between a worker and its database, which can go away and come back. */
export async function gateTo(server: ServerAddress): Promise<Gate> {
  if (!('host' in server)) throw new Error('the database server has no host');
  const sockets = new Set<Socket>();
  let isShut = false;
  const listener = createServer((near) => {
    near.on('error', () => undefined);
    if (isShut) {
      near.destroy();
      return;
    }
    const far = connect(server.port, server.host);
    for (const [one, other] of [
      [near, far],
      [far, near],
    ] as const) {
      sockets.add(one);
      one.on('error', () => undefined);
      one.on('close', () => {
        sockets.delete(one);
        other.destroy();
      });
      one.pipe(other);
    }
  });
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const address = listener.address();
  if (typeof address !== 'object' || address === null) throw new Error('the gate has no port');
  const cut = (): void => {
    for (const socket of sockets) socket.destroy();
  };
  return {
    address: { host: '127.0.0.1', port: address.port },
    shut: () => {
      isShut = true;
      cut();
    },
    open: () => {
      isShut = false;
    },
    close: async () => {
      const closed = once(listener, 'close');
      listener.close();
      cut();
      await closed;
    },
  };
}
