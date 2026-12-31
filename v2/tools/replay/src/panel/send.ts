import { connect } from 'node:net';
import { headersLeftOut, type Answer, type Header, type Request } from '@panel/recorder';

/** How long the panel may take for one answer. */
const patienceMs = 10_000;

const isLeftOut = new Set(headersLeftOut.headers.map(({ name }) => name.toLowerCase()));

/** What came back cannot be read as an answer. */
export class AnswerError extends Error {
  override readonly name = 'AnswerError';
}

/** Takes a body apart that was sent in pieces, each after its length. */
function joinChunks(bytes: Buffer): Buffer {
  const parts: Buffer[] = [];
  for (let at = 0; ;) {
    const end = bytes.indexOf('\r\n', at);
    const [, digits] = /^([0-9a-f]+)$/i.exec(bytes.toString('latin1', at, end)) ?? [];
    if (end === -1 || digits === undefined) throw new AnswerError('a piece of the body has no length');
    const [from, length] = [end + 2, Number.parseInt(digits, 16)];
    if (bytes.toString('latin1', from + length, from + length + 2) !== '\r\n') {
      throw new AnswerError('a piece of the body is not as long as it says');
    }
    if (length === 0) {
      if (bytes.length > from + 2) throw new AnswerError('there is something after the end of the body');
      return Buffer.concat(parts);
    }
    parts.push(bytes.subarray(from, from + length));
    at = from + length + 2;
  }
}

/**
 * Reads everything that came until the connection was closed. An answer that may have no body, such as a 304, is given
 * the bytes that came all the same, so that they are seen.
 */
export function readAnswer(method: string, bytes: Buffer): Answer {
  const end = bytes.indexOf('\r\n\r\n');
  const [first = '', ...lines] = bytes.toString('latin1', 0, Math.max(end, 0)).split('\r\n');
  const [, digits] = /^HTTP\/1\.1 (\d{3})( |$)/.exec(first) ?? [];
  if (end === -1 || digits === undefined) {
    throw new AnswerError(
      bytes.length === 0 ? 'the connection was closed without an answer' : 'this is no HTTP answer',
    );
  }
  const status = Number(digits);
  const headers = lines.map((line): Header => {
    const [, name, value = ''] = /^([^\s:]+):[ \t]*(.*?)[ \t]*$/.exec(line) ?? [];
    if (name === undefined) throw new AnswerError('a line of the headers is not a header');
    return { name, value };
  });
  const valueOf = (wanted: string): string | undefined =>
    headers.find(({ name }) => name.toLowerCase() === wanted)?.value;
  let body = bytes.subarray(end + 4);
  if (method !== 'HEAD' && status !== 304 && status !== 204) {
    const length = valueOf('content-length');
    if (valueOf('transfer-encoding')?.toLowerCase() === 'chunked') body = joinChunks(body);
    else if (length !== undefined && length !== String(body.length)) {
      throw new AnswerError(`Content-Length says ${length}, and ${body.length} bytes came`);
    }
  }
  const kept = headers.filter(({ name }) => !isLeftOut.has(name.toLowerCase()));
  // as in a recording; headers of the same name stay in the order in which they came
  kept.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return { status, headers: kept, body };
}

/**
 * Sends a recorded request, with its headers in their order and spelling, and gives the answer in the form of a
 * recording. It is written on the connection byte by byte, because an HTTP client would hide what is wrong with an
 * answer. The panel is told to believe this machine about the address of the client.
 */
export function send(port: number, { method, target, headers, body }: Request, client: string): Promise<Answer> {
  // what the recorder does as well: its HTTP client writes the method in capitals
  const verb = method.toUpperCase();
  const sized = body.length > 0 || verb === 'POST';
  const lines = [
    `${verb} ${target} HTTP/1.1`,
    ...headers.map(({ name, value }) => `${name}: ${value}`),
    `X-Forwarded-For: ${client}`,
    'Connection: close',
    ...(sized ? [`Content-Length: ${body.length}`] : []),
  ];
  return new Promise((resolve, reject) => {
    const parts: Buffer[] = [];
    let failure: Error | undefined;
    const socket = connect({ host: '127.0.0.1', port });
    socket.setTimeout(patienceMs, () =>
      socket.destroy(new AnswerError(`no answer within ${patienceMs / 1000} seconds`)),
    );
    socket.on('data', (part: Buffer) => parts.push(part));
    // the panel may answer and close before it has read all of a large body, so an error alone means nothing yet
    socket.on('error', (error) => (failure = error));
    socket.on('close', () => {
      try {
        if (failure && (parts.length === 0 || failure instanceof AnswerError)) throw failure;
        resolve(readAnswer(verb, Buffer.concat(parts)));
      } catch (error) {
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
    socket.write(Buffer.concat([Buffer.from(`${lines.join('\r\n')}\r\n\r\n`, 'latin1'), body]));
  });
}
