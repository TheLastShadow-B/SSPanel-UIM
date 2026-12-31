import { expect, test } from 'vitest';
import { readAnswer, requestBytes } from './wire.ts';

const bytes = (...lines: readonly string[]): Buffer => Buffer.from(lines.join('\r\n'), 'latin1');

test('a request goes out as the case has it', () => {
  const headers = [
    { name: 'hOsT', value: 'panel.example.com' },
    { name: 'User-Agent', value: '' },
    { name: 'X-Name', value: Buffer.from('名').toString('latin1') },
    { name: 'user-agent', value: 'again' },
  ];
  expect(requestBytes({ method: 'get', target: '/a%20b?c=%', headers, body: Buffer.from('{}') })).toEqual(
    Buffer.from(
      'get /a%20b?c=% HTTP/1.1\r\nhOsT: panel.example.com\r\nUser-Agent: \r\nX-Name: 名\r\nuser-agent: again\r\n\r\n{}',
    ),
  );
});

test('what cannot stand in a request is refused', () => {
  const one = { method: 'GET', target: '/', headers: [], body: Buffer.alloc(0) };
  expect(() => requestBytes({ ...one, target: '/a b' })).toThrow('without spaces');
  expect(() => requestBytes({ ...one, target: '/名' })).toThrow('without spaces');
  expect(() => requestBytes({ ...one, headers: [{ name: 'A', value: 'b\r\nC: d' }] })).toThrow('the end of a line');
  expect(() => requestBytes({ ...one, headers: [{ name: 'A', value: '名' }] })).toThrow('not a byte');
});

test('an answer with its length', () => {
  const answer = bytes('HTTP/1.1 200 OK', 'Content-Length: 4', 'X-Empty:', 'X-Two: a: b ', '', 'four');
  expect(readAnswer(answer, 'GET')).toEqual({
    status: 200,
    headers: [
      { name: 'Content-Length', value: '4' },
      { name: 'X-Empty', value: '' },
      { name: 'X-Two', value: 'a: b' },
    ],
    body: Buffer.from('four'),
  });
  for (let length = 0; length < answer.length; length++) {
    expect(readAnswer(answer.subarray(0, length), 'GET')).toBeUndefined();
  }
});

test('an answer in chunks', () => {
  const answer = bytes(
    'HTTP/1.1 200 OK',
    'Transfer-Encoding: chunked',
    '',
    '3',
    'a\r\n',
    'A',
    '0123456789',
    '0',
    '',
    '',
  );
  expect(readAnswer(answer, 'GET')?.body.toString()).toBe('a\r\n0123456789');
  for (let length = 0; length < answer.length; length++) {
    expect(readAnswer(answer.subarray(0, length), 'GET')).toBeUndefined();
  }
});

test('an answer without a body, and one that ends with the connection', () => {
  expect(readAnswer(bytes('HTTP/1.1 304 Not Modified', '', ''), 'GET')?.body).toHaveLength(0);
  expect(readAnswer(bytes('HTTP/1.1 200 OK', 'Content-Length: 4', '', ''), 'HEAD')?.body).toHaveLength(0);
  const open = bytes('HTTP/1.1 400 Bad Request', '', 'half');
  expect(readAnswer(open, 'GET')).toBeUndefined();
  expect(readAnswer(open, 'GET', true)?.body.toString()).toBe('half');
  expect(() => readAnswer(bytes('SSH-2.0', '', ''), 'GET')).toThrow('begins with');
});
