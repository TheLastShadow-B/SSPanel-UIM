import { request, type ClientRequest, type IncomingMessage } from 'node:http';
import { connect, type Socket } from 'node:net';
import { targetName, targetPort } from './target.ts';

/** Where a client program listens, for one customer on one node. */
export interface Door {
  readonly host: string;
  readonly port: number;
}

export interface Order {
  readonly up: number;
  readonly down: number;
  /** In milliseconds: after that it has failed. */
  readonly patience?: number;
  readonly name?: string;
}

export interface Fetched {
  /** Everything came, and the small server got everything. */
  readonly ok: boolean;
  /** Who the small server saw: has to be the node. */
  readonly from: string;
  /** What went through the tunnel, the lines of HTTP included: this is what the node has to count. */
  readonly up: number;
  readonly down: number;
  readonly ms: number;
}

export const answerTo = (asked: ClientRequest): Promise<IncomingMessage> =>
  new Promise((resolve, reject) => {
    asked.once('response', resolve).once('error', reject);
  });

function tunnel(door: Door, to: string, signal: AbortSignal): Promise<Socket> {
  return new Promise((resolve, reject) => {
    request({ ...door, method: 'CONNECT', path: to, headers: { host: to }, signal, agent: false })
      .once('connect', ({ statusCode }, socket: Socket) => {
        if (statusCode === 200) resolve(socket);
        else reject(new Error(`the client program said ${statusCode ?? 0}`));
      })
      .once('response', () => {
        reject(new Error('the client program did not open a tunnel'));
      })
      .once('error', reject)
      .end();
  });
}

async function lengthOf(message: IncomingMessage): Promise<number> {
  let bytes = 0;
  for await (const part of message) if (part instanceof Buffer) bytes += part.length;
  return bytes;
}

/** Sends and fetches so many bytes through a client program, as a program of the customer would. Never throws. */
export async function fetchThrough(door: Door, order: Order): Promise<Fetched> {
  const { up, down, patience = 20_000, name = targetName } = order;
  const start = performance.now();
  const signal = AbortSignal.timeout(patience);
  const to = `${name}:${targetPort}`;
  let [written, read, from, ok] = [0, 0, '', false];
  let socket: Socket | undefined;
  try {
    const open = await tunnel(door, to, signal);
    socket = open;
    signal.addEventListener('abort', () => open.destroy());
    const before = { written: open.bytesWritten, read: open.bytesRead };
    const asked = request({
      createConnection: () => open,
      method: 'POST',
      path: `/${down}`,
      headers: { host: to, 'content-length': up, connection: 'close' },
      signal,
    });
    asked.end(Buffer.alloc(up, 'y'));
    const answer = await answerTo(asked);
    from = String(answer.headers['x-from']);
    ok = (await lengthOf(answer)) === down && Number(answer.headers['x-got']) === up;
    [written, read] = [open.bytesWritten - before.written, open.bytesRead - before.read];
  } catch {
    // it did not get through: that is an answer as well
  } finally {
    socket?.destroy();
  }
  return { ok, from, up: written, down: read, ms: performance.now() - start };
}

/** Whether somebody listens there. */
export function isOpen(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host, port, timeout: 2000 });
    const end = (open: boolean) => () => {
      socket.destroy();
      resolve(open);
    };
    socket.once('connect', end(true)).once('error', end(false)).once('timeout', end(false));
  });
}
