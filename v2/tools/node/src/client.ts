import { request as plain } from 'node:http';
import { request as encrypted } from 'node:https';
import { z } from 'zod';

export interface PanelAddress {
  /** Such as http://127.0.0.1:20210, without a / at the end. */
  readonly url: string;
  /** What the request says in `Host`, when that is not the address it is sent to. */
  readonly host?: string;
  readonly key: string;
}

/** One request and what came of it. */
export interface Exchange {
  readonly node: number;
  readonly cycle: number;
  readonly method: 'GET' | 'POST';
  readonly path: string;
  readonly status: number | undefined;
  /** Why it did not work, if it did not. */
  readonly failure?: string;
}

interface Answer {
  readonly status: number;
  readonly etag: string | undefined;
  readonly body: string;
}

const envelope = z.object({ ret: z.number(), msg: z.string().optional(), data: z.unknown().optional() });
const patienceMs = 5000;

/** Speaks to the panel as one node: the key in the address, and for what it has read, `If-None-Match` with its ETag. */
export class PanelClient {
  readonly #panel: PanelAddress;
  readonly #node: number;
  readonly #report: (exchange: Exchange) => void;
  readonly #etags = new Map<string, string>();
  readonly #known = new Map<string, unknown>();
  cycle = 0;

  constructor(panel: PanelAddress, node: number, report: (exchange: Exchange) => void) {
    this.#panel = panel;
    this.#node = node;
    this.#report = report;
  }

  #send(
    method: 'GET' | 'POST',
    path: string,
    query: Record<string, string>,
    etag?: string,
    body?: string,
  ): Promise<Answer> {
    const { url, host, key } = this.#panel;
    const address = new URL(url + path);
    // the real program sends its key under both names
    address.search = new URLSearchParams({ key, muKey: key, ...query }).toString();
    const headers = {
      ...(host !== undefined && { host }),
      'user-agent': 'panel-stand-in-node',
      ...(etag !== undefined && { 'if-none-match': etag }),
      ...(body !== undefined && { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) }),
    };
    return new Promise((resolve, reject) => {
      const send = address.protocol === 'https:' ? encrypted : plain;
      const outgoing = send(address, { method, headers, signal: AbortSignal.timeout(patienceMs) }, (incoming) => {
        let text = '';
        incoming
          .setEncoding('utf8')
          .on('data', (part: string) => {
            text += part;
          })
          .on('error', reject)
          .on('end', () => {
            resolve({ status: incoming.statusCode ?? 0, etag: incoming.headers.etag, body: text });
          });
      });
      outgoing.on('error', reject).end(body);
    });
  }

  /** Sends one request, reports it, and returns the data of the answer; undefined when it failed or nothing is new. */
  async #exchange(
    method: 'GET' | 'POST',
    path: string,
    { query = {}, etag, body }: { query?: Record<string, string>; etag?: string; body?: unknown },
  ): Promise<{ data: unknown; etag: string | undefined } | undefined> {
    const said = { node: this.#node, cycle: this.cycle, method, path };
    let status: number | undefined;
    try {
      const answer = await this.#send(method, path, query, etag, body === undefined ? undefined : JSON.stringify(body));
      status = answer.status;
      if (status === 304 && etag) {
        this.#report({ ...said, status });
        return undefined;
      }
      let content: unknown;
      try {
        content = JSON.parse(answer.body);
      } catch {
        throw new Error('the answer is not JSON');
      }
      const { ret, msg = 'no reason given', data } = envelope.parse(content);
      if (status !== 200 || ret !== 1) throw new Error(`the panel refused: ${msg}`);
      this.#report({ ...said, status });
      return { data, etag: answer.etag };
    } catch (error) {
      const failure = error instanceof z.ZodError ? 'the answer has another form' : describe(error);
      this.#report({ ...said, status, failure });
      return undefined;
    }
  }

  /** Reads something that has an ETag. What was read before counts when the panel answers 304, or not at all. */
  async read<T>(path: string, schema: z.ZodType<T>, query: Record<string, string> = {}): Promise<T | undefined> {
    // before the first answer the real program sends the header too, with nothing in it
    const answer = await this.#exchange('GET', path, { query, etag: this.#etags.get(path) ?? '' });
    if (answer) {
      if (answer.etag !== undefined) this.#etags.set(path, answer.etag);
      this.#known.set(path, answer.data);
    }
    return this.#checked(path, schema, this.#known.get(path));
  }

  /** Reads something that the panel gives anew each time. */
  async readAlways<T>(path: string, schema: z.ZodType<T>): Promise<T | undefined> {
    const answer = await this.#exchange('GET', path, {});
    return answer && this.#checked(path, schema, answer.data);
  }

  async send(path: string, body: unknown, query: Record<string, string> = {}): Promise<void> {
    await this.#exchange('POST', path, { query, body });
  }

  #checked<T>(path: string, schema: z.ZodType<T>, data: unknown): T | undefined {
    if (data === undefined) return undefined;
    const result = schema.safeParse(data);
    if (result.success) return result.data;
    const failure = `the data has another form: ${result.error.issues.map((issue) => issue.path.join('.')).join(', ')}`;
    this.#report({ node: this.#node, cycle: this.cycle, method: 'GET', path, status: undefined, failure });
    return undefined;
  }
}

function describe(error: unknown): string {
  if (!(error instanceof Error)) return 'unknown';
  if (error.name === 'TimeoutError' || error.name === 'AbortError')
    return `no answer within ${patienceMs / 1000} seconds`;
  return 'code' in error ? `no connection (${String(error.code)})` : error.message;
}
