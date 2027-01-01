import { once } from 'node:events';
import { connect, createServer, type Socket } from 'node:net';
import type { ServerAddress } from '../connection/options.ts';

/** What does not pass on a connection. */
type Loss = 'nothing' | 'everything' | 'answers';

export interface Relay {
  readonly address: { readonly host: string; readonly port: number };
  /** How many connections were made to it so far, and how many of them the program still has. */
  readonly opened: number;
  readonly open: number;
  /** How many of them, of all that were made, have fallen silent. */
  readonly silent: number;
  /** How many the program ended in the way that takes back what is still on its way to the database. */
  readonly reset: number;
  /** How many pieces were sent to the database through it so far. */
  readonly passed: number;
  /**
   * From now on nothing passes on the connections that are open and on those that are made: as when the network is
   * gone, nobody hears of it. `answers`: the database still gets what is sent to it, and only its answers are lost.
   */
  silence(what?: Exclude<Loss, 'nothing'>): void;
  /** So many connections fall silent, each at the moment when a statement with this text comes by. */
  silenceAt(text: string, times: number): void;
  /** Connections that are made from now on are as they should be. Those that are silent stay so for ever. */
  heal(): void;
  /** Resolves when the next statement with this text comes by, or is lost here. */
  heard(text: string): Promise<void>;
  readonly close: () => Promise<void>;
}

/** Stands between a program and its database, for tests about a connection that falls silent without being closed. */
export async function relayTo(server: ServerAddress): Promise<Relay> {
  if (!('host' in server)) throw new Error('the database server has no host');
  let losesNow: Loss = 'nothing';
  let opened = 0;
  let open = 0;
  let reset = 0;
  let passed = 0;
  let picked = { text: '', times: 0 };
  const lines = new Set<{ loses: Loss }>();
  const sockets = new Set<Socket>();
  const waiting = new Set<{ readonly text: string; readonly go: () => void }>();

  const listener = createServer((near) => {
    opened++;
    open++;
    near.on('close', () => open--);
    near.on('error', (error) => {
      if ('code' in error && error.code === 'ECONNRESET') reset++;
    });
    const far = connect(server.port, server.host);
    const line = { loses: losesNow };
    lines.add(line);
    near.on('data', (part) => {
      if (picked.times > 0 && line.loses === 'nothing' && part.includes(picked.text)) {
        picked.times--;
        line.loses = 'everything';
      }
      if (line.loses !== 'everything') {
        passed++;
        far.write(part);
      }
      for (const one of waiting) {
        if (!part.includes(one.text)) continue;
        waiting.delete(one);
        one.go();
      }
    });
    far.on('data', (part) => {
      if (line.loses === 'nothing') near.write(part);
    });
    for (const [one, other] of [
      [near, far],
      [far, near],
    ] as const) {
      sockets.add(one);
      one.on('error', () => undefined);
      one.on('close', () => {
        sockets.delete(one);
        // where the network is gone, the other end does not hear of this either
        if (line.loses === 'nothing') other.destroy();
      });
    }
  });
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const address = listener.address();
  if (typeof address !== 'object' || address === null) throw new Error('the relay has no port');

  return {
    address: { host: '127.0.0.1', port: address.port },
    get opened() {
      return opened;
    },
    get open() {
      return open;
    },
    get silent() {
      return [...lines].filter(({ loses }) => loses !== 'nothing').length;
    },
    get reset() {
      return reset;
    },
    get passed() {
      return passed;
    },
    silence: (what = 'everything') => {
      losesNow = what;
      for (const line of lines) line.loses = what;
    },
    silenceAt: (text, times) => {
      picked = { text, times };
    },
    heal: () => {
      losesNow = 'nothing';
    },
    heard: (text) =>
      new Promise((resolve) => {
        waiting.add({ text, go: resolve });
      }),
    close: async () => {
      const closed = once(listener, 'close');
      listener.close();
      for (const socket of sockets) socket.destroy();
      await closed;
    },
  };
}
