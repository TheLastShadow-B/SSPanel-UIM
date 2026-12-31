import { expect, test } from 'vitest';
import { readAnswer } from './send.ts';

const read = (text: string, method = 'GET'): ReturnType<typeof readAnswer> =>
  readAnswer(method, Buffer.from(text.replaceAll('\n', '\r\n')));

test('headers keep their spelling and are sorted as in a recording, without those that are left out', () => {
  const answer = read('HTTP/1.1 200 OK\nb: 2\nETag: W/"1"\nDate: now\nb:1\ncontent-length: 2\nServer: x\n\nok');
  expect(answer).toEqual({
    status: 200,
    headers: [
      { name: 'ETag', value: 'W/"1"' },
      { name: 'b', value: '2' },
      { name: 'b', value: '1' },
    ],
    body: Buffer.from('ok'),
  });
});

test('a body in pieces is put together', () => {
  const answer = read('HTTP/1.1 200 OK\nTransfer-Encoding: chunked\n\n3\nabc\na\n0123456789\n0\n\n');
  expect(answer.body.toString()).toBe('abc0123456789');
});

test('a body where none may be is seen', () => {
  expect(read('HTTP/1.1 304 Not Modified\n\n{}').body.toString()).toBe('{}');
  expect(read('HTTP/1.1 200 OK\nContent-Length: 2\n\n', 'HEAD').body.toString()).toBe('');
  expect(read('HTTP/1.1 200 OK\nContent-Length: 2\n\n{}', 'HEAD').body.toString()).toBe('{}');
});

test.each([
  ['', 'without an answer'],
  ['hello', 'no HTTP answer'],
  ['HTTP/1.1 200 OK\nContent-Length: 3\n\nok', 'Content-Length says 3, and 2 bytes came'],
  ['HTTP/1.1 200 OK\nContent-Length: 1\n\nok', 'Content-Length says 1, and 2 bytes came'],
  ['HTTP/1.1 200 OK\nno header\n\n', 'not a header'],
  ['HTTP/1.1 200 OK\nTransfer-Encoding: chunked\n\n3\nab', 'not as long as it says'],
  ['HTTP/1.1 200 OK\nTransfer-Encoding: chunked\n\n2\nab\n', 'has no length'],
  ['HTTP/1.1 200 OK\nTransfer-Encoding: chunked\n\n0\n\nmore', 'after the end of the body'],
])('what cannot be right is refused: %j', (text, message) => {
  expect(() => read(text)).toThrow(message);
});
