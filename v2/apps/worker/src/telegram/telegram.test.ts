import { once } from 'node:events';
import { createServer, type Socket } from 'node:net';
import { afterEach, describe, expect, test } from 'vitest';
import { chat, token } from '../testing/telegram.ts';
import { askWhoItIs, sendMessage } from './telegram.ts';

const recipient = { token, chat };
const head = 'HTTP/1.1 200 OK\r\ncontent-type: application/json\r\n';
let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

/** A server that does this with every connection. Returns its address without the kind of connection. */
async function serve(behaviour: (socket: Socket) => void): Promise<string> {
  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on('error', () => undefined);
    behaviour(socket);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  close = async () => {
    const closed = once(server, 'close');
    server.close();
    for (const socket of sockets) socket.destroy();
    await closed;
  };
  const address = server.address();
  if (typeof address !== 'object' || address === null) throw new Error('the server has no port');
  return `127.0.0.1:${address.port}`;
}
const send = (url: string) => sendMessage({ url, limitMs: 300, recipient }, { text: 'a message', replyTo: undefined });

describe('Telegram does not have the message, when', () => {
  test('nobody is at the address', async () => {
    const address = await serve(() => undefined);
    await close?.();
    close = undefined;
    const outcome = await send(`http://${address}`);
    expect(outcome).toMatchObject({ result: 'failed' });
    expect(JSON.stringify(outcome)).toContain('ECONNREFUSED');
  });

  test('the connection never becomes a secure one', async () => {
    const address = await serve(() => undefined);
    expect(await send(`https://${address}`)).toEqual({ result: 'failed', reason: 'no answer within 300 ms' });
  });
});

describe('nobody knows whether Telegram has the message, when', () => {
  test.each<[string, (socket: Socket) => void]>([
    ['no answer comes', () => undefined],
    ['the answer stops in the middle', (socket) => void socket.write(`${head}content-length: 100\r\n\r\n{"ok":tr`)],
  ])('%s', async (_, behaviour) => {
    const address = await serve((socket) => {
      socket.once('data', () => {
        behaviour(socket);
      });
    });
    expect(await send(`http://${address}`)).toEqual({ result: 'unknown', reason: 'no answer within 300 ms' });
  });

  test('the connection is cut off after it was sent', async () => {
    const address = await serve((socket) => void socket.once('data', () => void socket.destroy()));
    expect(await send(`http://${address}`)).toMatchObject({ result: 'unknown' });
  });

  test('somebody else answers in its place', async () => {
    const body = '<html>502 Bad Gateway</html>';
    const answer = `HTTP/1.1 502 Bad Gateway\r\ncontent-length: ${body.length}\r\n\r\n${body}`;
    const address = await serve((socket) => void socket.once('data', () => void socket.write(answer)));
    const reason = '502, an answer that is none of Telegram';
    expect(await send(`http://${address}`)).toEqual({ result: 'unknown', reason });
  });
});

describe('whether Telegram is there', () => {
  const answering = (status: string, body: string) =>
    serve(
      (socket) =>
        void socket.once(
          'data',
          () => void socket.write(`HTTP/1.1 ${status}\r\ncontent-length: ${body.length}\r\n\r\n${body}`),
        ),
    );
  const askAt = (address: string) => askWhoItIs({ url: `http://${address}`, limitMs: 300, recipient });

  test('it is, when it says who the bot is', async () => {
    expect(await askAt(await answering('200 OK', '{"ok":true,"result":{"id":1,"is_bot":true}}'))).toEqual({
      result: 'there',
    });
  });

  test.each([
    [
      'somebody else answers',
      '502 Bad Gateway',
      '<html></html>',
      { reason: '502, an answer that is none of Telegram' },
    ],
    ['somebody else says that all is well', '200 OK', 'ok', { reason: '200, an answer that is none of Telegram' }],
    [
      'it wants to be left alone',
      '429 Too Many Requests',
      '{"ok":false,"description":"later","parameters":{"retry_after":7}}',
      { reason: '429, later', waitSeconds: 7 },
    ],
    ['it does not know the bot', '401 Unauthorized', '{"ok":false,"description":"who"}', { reason: '401, who' }],
  ])('it is not, when %s', async (_, status, body, why) => {
    expect(await askAt(await answering(status, body))).toEqual({ result: 'failed', ...why });
  });

  test('it is not, when no answer comes, or nobody is at the address', async () => {
    const address = await serve(() => undefined);
    expect(await askAt(address)).toEqual({ result: 'failed', reason: 'no answer within 300 ms' });
    await close?.();
    close = undefined;
    expect(await askAt(address)).toMatchObject({ result: 'failed' });
  });
});

test('a message goes out as plain text in letters of every kind, whole', async () => {
  const parts: Buffer[] = [];
  const arrived = (): string => Buffer.concat(parts).toString();
  const body = '{"ok":true,"result":{"message_id":7}}';
  const address = await serve((socket) => {
    socket.on('data', (part: Buffer) => {
      parts.push(part);
      if (arrived().endsWith('}}')) socket.write(`${head}content-length: ${body.length}\r\n\r\n${body}`);
    });
  });
  const words = '节点故障：<b>香港</b> 🇭🇰';
  const outcome = await sendMessage({ url: `http://${address}`, limitMs: 300, recipient }, { text: words, replyTo: 5 });
  expect(outcome).toEqual({ result: 'sent', telegramId: 7 });
  expect(JSON.parse(arrived().split('\r\n\r\n')[1] ?? '')).toEqual({
    chat_id: chat,
    text: words,
    link_preview_options: { is_disabled: true },
    reply_parameters: { message_id: 5, allow_sending_without_reply: true },
  });
});
