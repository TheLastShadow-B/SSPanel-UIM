/**
 * The test server: node main.ts <file of the clock> [<words of a job>]
 *
 * It takes the same clock and configuration as the new panel, and answers from the recordings. Nobody tells it which
 * recording it is asked for: it looks for the one that fits the request, its clock, its configuration, its database and
 * what it has counted in Redis. So a state that the replay does not make correctly ends in an answer 500.
 */
import { once } from 'node:events';
import { createServer, type Socket } from 'node:net';
import { STATUS_CODES } from 'node:http';
import { fileClock } from '@panel/api/dev/file-clock.ts';
import { addressFinder } from '@panel/api/src/access/address.ts';
import { loadConfig } from '@panel/api/src/config/config.ts';
import { createLog } from '@panel/api/src/log/log.ts';
import { createRedis } from '@panel/api/src/redis/client.ts';
import { isSize, makeDataset } from '@panel/dataset';
import { inSession, type Dataset } from '@panel/db/tools';
import { readRecordings, type Step } from '../choose.ts';
import { apply, type Session } from '../panel/apply.ts';
import { faults, type Fault, type Reply } from './faults.ts';
import { ownSetting } from './index.ts';
import { configOf, describeRequest, Memory, type Last, type Seen } from './memory.ts';

const [clockFile = '', ...words] = process.argv.slice(2);
const clock = fileClock(clockFile);
const config = loadConfig(process.env);
const log = createLog(clock, config.logLevel);
const redis = createRedis(config.redis, log);
const addressOf = addressFinder(config.http.trustedProxies);
const faultName = process.env['REPLAY_FAULT'] ?? '';
const fault: Fault | undefined = faults[faultName];

const chains = readRecordings();
const memory = new Memory(chains);

/** A dataset that recordings start from, and what tells it from the others when it is in the database. */
interface Data {
  readonly checksum: string;
  readonly rows: string;
  readonly settings: ReadonlyMap<string, string>;
}

/** No recording adds or removes a row of these. */
const steady = ['user', 'node', 'link'] as const;

function dataOf(checksum: string, { tables }: Dataset): Data {
  const find = (name: string): Dataset['tables'][number] | undefined => tables.find(({ table }) => table === name);
  const config = find('config');
  const [item = -1, value = -1] = ['item', 'value'].map((column) => config?.columns.indexOf(column));
  return {
    checksum,
    rows: steady.map((name) => find(name)?.rows.length ?? 0).join(' '),
    settings: new Map((config?.rows ?? []).map((row) => [row[item] ?? '', row[value] ?? ''])),
  };
}

const known = [...new Map(chains.map(({ data }) => [data.dataset, data])).values()].map(({ dataset, seed, size }) => {
  if (!isSize(size)) throw new Error(`there is no dataset of the size ${size}`);
  return dataOf(dataset, makeDataset(seed, size));
});
if (new Set(known.map(({ rows }) => rows)).size < known.length) throw new Error('two datasets cannot be told apart');

/** What a value of `config` stands for, in the JSON of a recording. Only the test server's own settings need it. */
const asJson = (value: string, old: string, known: readonly string[]): string =>
  known.find((json) => carried(json) === value) ?? `${old} has a value of no recording: ${value}`;
const carried = (json: string): string => {
  const value: unknown = JSON.parse(json);
  if (typeof value === 'boolean') return value ? '1' : '0';
  return typeof value === 'string' ? value : JSON.stringify(value);
};

/** Every value that a recording gives to a key of the old configuration. */
const given = new Map<string, Set<string>>();
for (const { steps } of chains) {
  for (const { recording } of steps) {
    for (const [old, json] of Object.entries(recording.config)) given.set(old, (given.get(old) ?? new Set()).add(json));
  }
}

async function look(session: Session, doing: string): Promise<Seen> {
  const settings: Record<string, string | null> = {};
  const own: Record<string, string> = {};
  const counts = steady.map((name) => `(SELECT COUNT(*) FROM \`${name}\`)`).join(', ');
  const rows = await session.value(`SELECT CONCAT_WS(' ', ${counts})`);
  const data = known.find((one) => one.rows === rows);
  const prefix = ownSetting('');
  const missing = new Set(data?.settings.keys());
  for (const row of await session.rows('SELECT item, value FROM config')) {
    const [item, value] = [String(row['item']), String(row['value'])];
    missing.delete(item);
    if (item.startsWith(prefix)) {
      const old = item.slice(prefix.length);
      if (value !== 'not set') own[old] = asJson(value, old, [...(given.get(old) ?? [])]);
    } else if (data?.settings.has(item) && data.settings.get(item) !== value) settings[item] = value;
  }
  for (const item of missing) settings[item] = null;
  return {
    data: data?.checksum ?? `none that is known, with ${String(rows)} rows`,
    doing,
    clock: clock.now().getTime() / 1000,
    zone: config.timeZone,
    config: { ...configOf(config), ...own },
    settings,
  };
}

const isLast = (value: unknown): value is Last => typeof value === 'object' && value !== null && 'names' in value;

/** Finds the recording for what is seen, does to the database what it says, and remembers it. */
async function perform(session: Session, doing: string): Promise<Step> {
  let seen = await look(session, doing);
  const noted: unknown = JSON.parse((await redis.get('last')) ?? 'null');
  const last = isLast(noted) ? noted : undefined;
  let found = memory.find(seen, last);
  const breaks = fault !== undefined && found.steps.some(({ name }) => name === fault.breaks);
  if (breaks && fault.seen) {
    seen = fault.seen(seen);
    found = memory.find(seen, last);
  }
  const [step] = found.steps;
  if (!step) throw new Error(memory.explain(seen, last));
  // the first of several equal requests makes all changes: the replay looks at the database after the last
  if (found.count === 1) {
    const { changes } = step.recording;
    for (const change of breaks && fault.changes ? fault.changes(changes) : changes) await apply(session, change);
  }
  const count =
    breaks && fault.count && last?.names.includes(step.name) !== true ? fault.count(found.count) : found.count;
  await redis.set('last', JSON.stringify({ names: found.steps.map(({ name }) => name), count }));
  return step;
}

// --- the server --------------------------------------------------------------

/** Everything that one connection asks for: the lines of the headers and the body. */
async function read(socket: Socket): Promise<{ lines: readonly string[]; body: Buffer }> {
  let bytes = Buffer.alloc(0);
  for (;;) {
    const end = bytes.indexOf('\r\n\r\n');
    if (end !== -1) {
      const lines = bytes.toString('latin1', 0, end).split('\r\n');
      const length = Number(/^content-length: (\d+)$/im.exec(lines.join('\n'))?.[1] ?? 0);
      if (bytes.length >= end + 4 + length) return { lines, body: bytes.subarray(end + 4) };
    }
    const given: unknown[] = await once(socket, 'data');
    const part = given[0];
    if (!Buffer.isBuffer(part)) throw new Error('the connection gives something else than bytes');
    bytes = Buffer.concat([bytes, part]);
  }
}

/** Added by whoever sends. No recording has them, except X-Forwarded-For, which then comes before the added one. */
const added = new Set(['connection', 'content-length']);

async function answer(session: Session, socket: Socket): Promise<{ method: string; reply: Reply }> {
  const { lines, body } = await read(socket);
  const [first = '', ...rest] = lines;
  const [method = '', target = ''] = first.split(' ');
  const all = rest.map((line) => {
    const at = line.indexOf(':');
    return { name: line.slice(0, at), value: line.slice(at + 1).trim() };
  });
  const forwarded = all.filter(({ name }) => name.toLowerCase() === 'x-forwarded-for');
  const headers = all.filter((one) => one !== forwarded.at(-1) && !added.has(one.name.toLowerCase()));
  const client = addressOf(socket.remoteAddress ?? '', forwarded.map(({ value }) => value).join(', ') || null);
  const { name, recording } = await perform(session, describeRequest({ method, target, headers, body }, client));
  if (!('answer' in recording)) throw new Error('a job is asked for with a request');
  const reply = fault?.reply && name === fault.breaks ? fault.reply(recording.answer) : recording.answer;
  return { method, reply };
}

/** Long bodies go in pieces, as a server sends them that does not know the length beforehand. */
function write(method: string, { status, headers, body }: Reply): Buffer {
  const inPieces = body.length > 500;
  const half = Math.floor(body.length / 2);
  const pieces = [body.subarray(0, half), body.subarray(half), Buffer.alloc(0)];
  const lines = [
    `HTTP/1.1 ${status} ${STATUS_CODES[status] ?? ''}`,
    ...headers.map(({ name, value }) => `${name}: ${value}`),
    'Connection: close',
    inPieces ? 'Transfer-Encoding: chunked' : `Content-Length: ${body.length}`,
  ];
  const chunks = pieces.flatMap((piece) => [
    Buffer.from(`${piece.length.toString(16)}\r\n`),
    piece,
    Buffer.from('\r\n'),
  ]);
  return Buffer.concat([
    Buffer.from(`${lines.join('\r\n')}\r\n\r\n`, 'latin1'),
    ...(method === 'HEAD' ? [] : inPieces ? chunks : [body]),
  ]);
}

function serve(session: Session): Promise<void> {
  const server = createServer((socket) => {
    answer(session, socket)
      .catch((error: unknown) => {
        const text = error instanceof Error ? error.message : String(error);
        log.error({ error: { type: 'the test server:', message: text } }, 'no recording fits');
        return { method: 'GET', reply: { status: 500, headers: [], body: Buffer.from(text) } };
      })
      .then(({ method, reply }) => socket.end(write(method, reply)))
      .catch(() => socket.destroy());
    socket.on('error', () => undefined);
  });
  server.listen(config.http.port, config.http.host, () => {
    const address = server.address();
    log.info({ port: typeof address === 'object' ? address?.port : 0 }, 'listening');
  });
  return new Promise((resolve) => server.on('close', resolve));
}

await redis.connect();
await inSession(config.database, async (session) => {
  if (words.length === 0) {
    await serve(session);
    return;
  }
  const { recording } = await perform(session, words.join(' '));
  if ('exitCode' in recording) process.exitCode = recording.exitCode;
});
redis.disconnect();
