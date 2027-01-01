import { once } from 'node:events';
import { connect, createServer, type Socket } from 'node:net';

/** Stands between two programs, so that one can go away for the other and come back. */
export interface Line {
  readonly port: number;
  /** Ends every connection and takes no new one. */
  readonly cut: () => Promise<void>;
  readonly mend: () => Promise<void>;
  /**
   * Keeps everything that is said from now on, in both directions, until `release`. Whoever has asked something waits for
   * the answer that long, so what is under way stays under way.
   */
  readonly hold: () => void;
  readonly release: () => void;
}

export async function openLine(to: () => { readonly host: string; readonly port: number }): Promise<Line> {
  const open = new Set<Socket>();
  const pairs = new Set<readonly [Socket, Socket]>();
  let isHeld = false;
  const server = createServer((near) => {
    const far = connect(to());
    const pair = [near, far] as const;
    pairs.add(pair);
    for (const [one, other] of [pair, [far, near] as const]) {
      open.add(one);
      one.on('error', () => undefined);
      one.on('close', () => {
        open.delete(one);
        pairs.delete(pair);
        other.destroy();
      });
      if (!isHeld) one.pipe(other);
    }
  });
  const listen = async (port: number): Promise<number> => {
    server.listen(port, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('the line has no port');
    return address.port;
  };
  const port = await listen(0);
  return {
    port,
    cut: async () => {
      if (!server.listening) return;
      const closed = once(server, 'close');
      server.close();
      for (const socket of open) socket.destroy();
      await closed;
    },
    mend: async () => {
      if (!server.listening) await listen(port);
    },
    hold: () => {
      isHeld = true;
      for (const [near, far] of pairs) {
        near.unpipe(far);
        far.unpipe(near);
      }
    },
    release: () => {
      if (!isHeld) return;
      isHeld = false;
      for (const [near, far] of pairs) {
        near.pipe(far);
        far.pipe(near);
      }
    },
  };
}
