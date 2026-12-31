import { connect, type Socket } from 'node:net';
import type { Answer, Header, Request } from './recording.ts';

// HTTP/1.1 over a plain socket. A client library would mend what a case asks for on its way: Node's turns the method
// into capitals, refuses some addresses and adds headers. Here the panel gets what the recording says, and no more.

const printable = /^[\x21-\x7e]+$/;

/** The bytes of a request. Header values are bytes too, one for each character. */
export function requestBytes({ method, target, headers, body }: Request): Buffer {
  if (!printable.test(method) || !printable.test(target)) {
    throw new Error(`the first line of a request is ASCII without spaces: ${method} ${target}`);
  }
  const lines = [`${method} ${target} HTTP/1.1`, ...headers.map(({ name, value }) => `${name}: ${value}`)];
  if (lines.some((line) => /[\r\n\0]/.test(line) || /[^\0-\xff]/.test(line))) {
    throw new Error('a header holds the end of a line, or a character that is not a byte');
  }
  return Buffer.concat([Buffer.from(`${lines.join('\r\n')}\r\n\r\n`, 'latin1'), body]);
}

/** The body in chunks that starts here, or nothing when its end is not there yet. */
function readChunks(bytes: Buffer, start: number): Buffer | undefined {
  const parts: Buffer[] = [];
  let at = start;
  for (;;) {
    const end = bytes.indexOf('\r\n', at);
    if (end === -1) return undefined;
    const size = Number.parseInt(bytes.toString('latin1', at, end), 16);
    if (!Number.isSafeInteger(size)) throw new Error('a chunk of the answer has no size');
    at = end + 2;
    if (bytes.length < at + size + 2) return undefined;
    if (size === 0) return Buffer.concat(parts);
    parts.push(bytes.subarray(at, at + size));
    at += size + 2;
  }
}

/** The answer at the start of these bytes, or nothing when it is not complete. `closed`: no more bytes will come. */
export function readAnswer(bytes: Buffer, method: string, closed = false): Answer | undefined {
  const end = bytes.indexOf('\r\n\r\n');
  if (end === -1) return undefined;
  const [first = '', ...lines] = bytes.toString('latin1', 0, end).split('\r\n');
  const status = Number(/^HTTP\/1\.1 (\d{3})/.exec(first)?.[1]);
  if (!status) throw new Error(`the answer begins with ${JSON.stringify(first.slice(0, 80))}`);
  const headers = lines.map((line): Header => {
    const [, name = '', value = ''] = /^([^:]+):[ \t]*(.*?)[ \t]*$/.exec(line) ?? [];
    return { name, value };
  });
  const header = (name: string): string | undefined =>
    headers.find((one) => one.name.toLowerCase() === name)?.value.toLowerCase();
  const from = end + 4;
  const whole = (body: Buffer | undefined): Answer | undefined => body && { status, headers, body };
  if (method === 'HEAD' || status === 204 || status === 304) return whole(Buffer.alloc(0));
  if (header('transfer-encoding') === 'chunked') return whole(readChunks(bytes, from));
  const length = header('content-length');
  if (length === undefined) return whole(closed ? bytes.subarray(from) : undefined);
  return whole(bytes.length < from + Number(length) ? undefined : bytes.subarray(from, from + Number(length)));
}

/** One connection to a web server, opened again when the server has closed it. One request at a time. */
export class Wire {
  readonly #port: number;
  #socket: Socket | undefined;

  constructor(port: number) {
    this.#port = port;
  }

  send(request: Request): Promise<Answer> {
    const bytes = requestBytes(request);
    const socket = (this.#socket ??= connect(this.#port, '127.0.0.1').setNoDelay());
    const what = `${request.method} ${request.target}`;
    return new Promise((resolve, reject) => {
      let got = Buffer.alloc(0);
      const done = (error: Error | undefined, answer?: Answer): void => {
        socket.removeAllListeners();
        // whoever closes it while nobody asks anything: the next request opens another
        socket.on('error', () => undefined).on('close', () => (this.#socket = undefined));
        const keep = answer?.headers.every(({ name, value }) => !/^connection$/i.test(name) || !/close/i.test(value));
        if (!keep) this.close();
        if (answer) resolve(answer);
        else reject(error ?? new Error(`the connection was closed before the answer to ${what} was complete`));
      };
      const read = (closed: boolean): void => {
        try {
          const answer = readAnswer(got, request.method, closed);
          if (answer || closed) done(undefined, answer);
        } catch (error) {
          done(error instanceof Error ? error : new Error(String(error)));
        }
      };
      socket.removeAllListeners();
      socket.setTimeout(30_000);
      socket.on('timeout', () => {
        done(new Error(`no answer to ${what}`));
      });
      socket.on('error', done);
      socket.on('close', () => {
        read(true);
      });
      socket.on('data', (part) => {
        got = Buffer.concat([got, Buffer.from(part)]);
        read(false);
      });
      socket.write(bytes);
    });
  }

  close(): void {
    this.#socket?.destroy();
    this.#socket = undefined;
  }
}
