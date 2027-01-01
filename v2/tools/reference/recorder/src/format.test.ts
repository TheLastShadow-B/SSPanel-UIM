import { describe, expect, test } from 'vitest';
import { FormatError, readFile, writeFile } from './format.ts';
import { escape, readBody, readValue, unescape, writeBody, writeValue } from './lines.ts';
import type { Recording, RecordingFile } from './recording.ts';

const users = Array.from({ length: 3 }, (_, id) => ({
  id,
  uuid: 'ca9a4700-0000-4000-8000-000000000001',
  name: '名字 "a/b"',
}));
const bodies: Readonly<Record<string, Buffer>> = {
  nothing: Buffer.from(''),
  'a word': Buffer.from('ok'),
  'one end of line': Buffer.from('\n'),
  'several lines': Buffer.from('<html>\n\n  <p>\ttext</p>\n</html>'),
  'several lines with an end': Buffer.from('a\nb\n'),
  'lines of Windows': Buffer.from('a\r\nb\r\n'),
  'text that looks like the format': Buffer.from('> a\n=== b\n| c\n% d\n\n'),
  'a percent sign': Buffer.from('100%\n%41'),
  'a long JSON text': Buffer.from(JSON.stringify({ ret: 1, data: users, more: { a: [], b: {}, c: '\\"]}' } })),
  'a long JSON text with spaces': Buffer.from(` { "ret" : 1 , "data" : ${JSON.stringify(users)} , "x":[ 1,2 ] } `),
  'bytes that are no text': Buffer.from([0xff, 0x00, 0x41, 0x25, 0x0a, 0xc3]),
  'characters that cannot be seen': Buffer.from('a\u200bb\ufeffc\u2028d\u0000'),
};

describe('a body comes back byte for byte', () => {
  test.each(Object.entries(bodies))('%s', (_, body) => {
    const lines = writeBody(body);
    expect(lines.every((line) => /^(> .+|\| .+|\||% .+)$/s.test(line) && !line.includes('\n'))).toBe(true);
    expect(readBody(lines)).toEqual(body);
  });

  test('a long JSON text has one customer on a line', () => {
    const lines = writeBody(bodies['a long JSON text'] ?? Buffer.of());
    expect(lines.filter((line) => line.startsWith('> {"id":'))).toHaveLength(3);
  });
});

test.each([null, '', 'text', '= text', 'is null', ' ends ', 'two\nlines', '100 %', '\u200f'])(
  'the value %j comes back',
  (value) => {
    const line = writeValue(value);
    expect(line).not.toMatch(/\n|\s$/);
    expect(readValue(line)).toBe(value);
  },
);

test('bytes that cannot be seen are written as numbers', () => {
  expect(escape(Buffer.from('a%\n'))).toBe('a%25%0A');
  expect(unescape('a%25%0A').toString()).toBe('a%\n');
  expect(() => unescape('%zz')).toThrow();
});

const recording: Recording = {
  name: 'users/example',
  about: 'an example',
  shows: ['kind-14'],
  clock: 1_772_328_600,
  zone: 'Asia/Shanghai',
  config: { keep_connect: 'true' },
  settings: { traffic_log: '1', subscribe_log: null },
  client: '127.0.0.1',
  times: 1,
  request: {
    method: 'POST',
    target: '/mod_mu/users?key=a',
    headers: [{ name: 'Host', value: 'panel.example.com' }],
    body: Buffer.from('{"data":[]}'),
  },
  answer: { status: 200, headers: [{ name: 'X-Name', value: '\u00e5\u0090\u008d' }], body: Buffer.from('ok\n') },
  changes: [
    { table: 'node', key: { id: '5' }, before: { node_heartbeat: '0' }, after: { node_heartbeat: '1772328600' } },
    { table: 'detect_log', key: { id: '4' }, after: { id: '4', name: null, text: '' } },
    { table: 'link', key: { id: 'a b=c' }, before: { id: 'a b=c' } },
  ],
};
const job: Recording = {
  name: 'users/job',
  about: 'a job',
  shows: ['kind-14'],
  clock: 1_772_328_600,
  zone: 'UTC',
  config: {},
  settings: {},
  after: 'users/example',
  client: '',
  times: 1,
  job: 'Tool resetTodayBandwidth',
  exitCode: 0,
  changes: [],
};
const later: Recording = {
  name: 'users/later',
  about: 'half a minute later',
  shows: [],
  clock: 1_772_328_630,
  zone: 'UTC',
  config: {},
  settings: {},
  after: 'users/job',
  waits: 30,
  client: '2001:db8::10',
  times: 2,
  request: { method: 'GET', target: '/', headers: [], body: Buffer.of() },
  answer: { status: 401, headers: [], body: Buffer.of() },
  counts: [
    { of: 'address', value: '2001:db8::10', count: 2 },
    { of: 'key', value: 'a = 1\n', count: 1 },
  ],
  changes: [],
};
const file: RecordingFile = {
  origin: {
    group: 'example',
    commit: 'abc',
    seed: 1,
    size: 'small',
    dataset: 'def',
    versions: { php: '8.4', 'yaml extension': '2' },
  },
  recordings: [recording, job, later, { ...later, name: 'users/none', counts: [] }],
};

const written = `recordings 1
group example
commit abc
seed 1
size small
dataset def
version php = 8.4
version yaml extension = 2

=== users/example
about an example
shows kind-14
clock 1772328600 = 2026-03-01T09:30:00+08:00
zone Asia/Shanghai
config keep_connect = true
setting traffic_log = 1
setting subscribe_log is not there
start dataset
client 127.0.0.1
request POST /mod_mu/users?key=a
header Host: panel.example.com
> {"data":[]}
answer 200
header% X-Name: 名
| ok
changed node id=5
- node_heartbeat = 0
+ node_heartbeat = 1772328600
added detect_log id=4
+ id = 4
+ name is null
+ text is empty
removed link id=a%20b%3Dc
- id = a b=c

=== users/job
about a job
shows kind-14
clock 1772328600 = 2026-03-01T01:30:00+00:00
zone UTC
start after users/example
job Tool resetTodayBandwidth
exit 0
changes nothing

=== users/later
about half a minute later
clock 1772328630 = 2026-03-01T01:30:30+00:00
zone UTC
start after users/job
waits 30
client 2001:db8::10
times 2
request GET /
answer 401
counted address 2001:db8::10 = 2
counted key a = 1%0A = 1
changes nothing

=== users/none
about half a minute later
clock 1772328630 = 2026-03-01T01:30:30+00:00
zone UTC
start after users/job
waits 30
client 2001:db8::10
times 2
request GET /
answer 401
counted nothing
changes nothing
`;

test('a file comes back as it was', () => {
  const text = writeFile(file);
  expect(readFile(text)).toEqual(file);
  expect(text).toBe(written);
});

test('a file that the recorder would not write is refused, with the line', () => {
  const text = writeFile(file);
  expect(() => readFile(text.replace('header Host: ', 'header Host:  '))).not.toThrow();
  for (const wrong of [
    text.replace('+08:00', '+09:00'),
    text.replace('\n\n===', '\n==='),
    text.replace('answer 200', 'answer ok'),
    text.replace('is null', 'null'),
    text.replace('changes nothing\n', ''),
    text.replace('counted address', 'counted node'),
    text.replace('waits 30', 'waits long'),
    text.replace('counted nothing\n', 'counted nothing\ncounted key a = 1\n'),
    `${text}\n`,
    text.trimEnd(),
  ]) {
    expect(() => readFile(wrong)).toThrow(FormatError);
  }
});
