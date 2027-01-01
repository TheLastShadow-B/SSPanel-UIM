import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import {
  Agent,
  createServer,
  request as send,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import { environment } from './environment.ts';
import { answerTo } from './fetch.ts';
import { plainAddress } from './target.ts';

export const panelName = 'panel.example.com';

/** One request and what came back. */
export interface Exchange {
  /** When it came and when it was over, in milliseconds. */
  readonly at: number;
  readonly done: number;
  readonly node: number;
  /** Such as "GET users"; the number of the node is left out. */
  readonly what: string;
  /** 0 when the panel was not there. */
  readonly status: number;
  /** Whether the panel had taken the connection: when it did, and the status is 0, it hung up. */
  readonly reached: boolean;
  readonly sent: string;
  readonly answer: string;
}

const exchanges: Exchange[] = [];
/** Everything that the nodes asked and said so far, in the order in which it was over. */
export const allExchanges = (): readonly Exchange[] => exchanges;

async function bodyOf(message: IncomingMessage): Promise<Buffer> {
  const parts: Buffer[] = [];
  for await (const part of message) if (part instanceof Buffer) parts.push(part);
  return Buffer.concat(parts);
}

/** The name of the field that gets another one when that is the fault to make. Without it the node knows no limit. */
const renamed = '"node_speedlimit"';

interface Answer {
  readonly status: number;
  readonly headers: IncomingHttpHeaders;
  readonly body: Buffer;
}

/** What the fault that somebody asked for makes of an answer. */
function spoilt(what: string, { status, headers, body }: Answer): Answer {
  if (environment.fault === 'new-etag' && headers.etag) {
    return { status, headers: { ...headers, etag: `"${randomUUID()}"` }, body };
  }
  if (environment.fault === 'renamed-field' && what === 'GET users') {
    return { status, headers, body: Buffer.from(body.toString().replaceAll(renamed, '"node_speed_limit"')) };
  }
  return { status, headers, body };
}

// a connection for each request: one that is kept would end in the middle of a request when the panel stops
const agent = new Agent({ keepAlive: false });

interface Asked {
  readonly method: string;
  readonly url: string;
  readonly headers: readonly string[];
  readonly caller: string;
  readonly body: Buffer;
}

/** Asks the panel the same, and says on whose behalf. */
async function forward({ method, url, headers, caller, body }: Asked, onConnect: () => void): Promise<Answer> {
  const address = environment.side === 'old' ? 'X-Reference-Client' : 'X-Forwarded-For';
  const outgoing = send({
    ...environment.panel,
    agent,
    method,
    path: url,
    headers: [...headers, address, caller],
    setDefaultHeaders: false,
  });
  outgoing.on('socket', (socket) => socket.once('connect', onConnect));
  outgoing.end(body);
  const incoming = await answerTo(outgoing);
  return { status: incoming.statusCode ?? 0, headers: incoming.headers, body: await bodyOf(incoming) };
}

/** Headers that are about one connection, and the length, which is counted anew. */
const ofConnection = new Set(['connection', 'keep-alive', 'transfer-encoding', 'content-length', 'date']);

function withoutEtag(headers: readonly string[]): readonly string[] {
  return headers.filter((_, at) => headers[at - (at % 2)]?.toLowerCase() !== 'if-none-match');
}

async function pass(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const at = Date.now();
  const { method = '', url = '' } = request;
  const { pathname, searchParams } = new URL(url, `http://${panelName}`);
  const inPath = /^\/mod_mu\/nodes\/(\d+)\//.exec(pathname)?.[1];
  const what = `${method} ${pathname.replace(/^\/mod_mu\//, '').replace(/\/\d+\//, '/')}`;
  const body = await bodyOf(request);
  const entry = { at, node: Number(inPath ?? searchParams.get('node_id') ?? 0), what, sent: body.toString() };
  let reached = false;
  try {
    const isRefused = environment.fault === 'traffic-500' && what === 'POST users/traffic';
    const headers = environment.fault === 'new-etag' ? withoutEtag(request.rawHeaders) : request.rawHeaders;
    const given = isRefused
      ? { status: 500, headers: {}, body: Buffer.from('{}') }
      : await forward({ method, url, headers, caller: plainAddress(request.socket.remoteAddress), body }, () => {
          reached = true;
        });
    const answer = spoilt(what, given);
    exchanges.push({ ...entry, done: Date.now(), status: answer.status, reached, answer: answer.body.toString() });
    response.writeHead(
      answer.status,
      Object.entries(answer.headers).flatMap(([name, value]) =>
        value === undefined || ofConnection.has(name) ? [] : [name, String(value)],
      ),
    );
    response.end(answer.body);
  } catch {
    // the node meets what it would meet without this in between: nobody answers
    exchanges.push({ ...entry, done: Date.now(), status: 0, reached, answer: '' });
    response.destroy();
  }
}

/**
 * Stands between the nodes and the panel, in the place of the web server that an installation has there, and passes on
 * what both say, unchanged. It writes down every request, so that the run can wait for the nodes instead of guessing,
 * and can tell what a node reported from what the panel made of it. It is also where a fault is put in on purpose.
 */
export async function startFront(): Promise<void> {
  const server = createServer((request, response) => {
    pass(request, response).catch(() => response.destroy());
  });
  server.listen(80, '::');
  await once(server, 'listening');
}
