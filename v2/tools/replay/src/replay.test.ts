import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, test, vi } from 'vitest';
import { choose, readRecordings } from './choose.ts';
import { newPanel } from './new-panel.ts';
import { replay, type Outcome } from './replay.ts';
import { faults } from './test-server/faults.ts';
import { testServer } from './test-server/index.ts';

// only for a run that hangs: these start many servers beside all other checks, and the time grows with the recordings.
// With 1,617 of them it is 40 seconds on the test machine and more than a minute on GitHub's.
vi.setConfig({ testTimeout: 240_000 });

const all = readRecordings();
const different = (outcomes: readonly Outcome[]): readonly Outcome[] =>
  outcomes.filter(({ differences }) => differences.length > 0);
const firstLines = (outcomes: readonly Outcome[]): readonly (string | undefined)[] =>
  outcomes.map(({ differences }) => differences[0]?.lines[0]);

test.concurrent('the test server answers a sample of everything in the same way', async () => {
  // whatever is special about its state, and one of twelve of the others; `panel check recordings all --test-server` has all
  const sample = all.filter(({ steps }, index) => {
    const [first] = steps;
    if (index % 12 === 0 || steps.length > 1 || !first) return true;
    const { config, settings, zone, client, times } = first.recording;
    const plain = Object.keys(config).length + Object.keys(settings).length === 0 && zone === 'Asia/Shanghai';
    return !plain ? index % 3 === 0 : times > 1 || !['127.0.0.1', ''].includes(client);
  });
  const outcomes = await replay(sample, testServer());
  expect(different(outcomes)).toEqual([]);
  expect(outcomes.length).toBeGreaterThan(80);
});

describe('each fault of the test server is noticed, once and in the right place', () => {
  test.concurrent.each(Object.entries(faults))('%s', async (name, { breaks, noticed = breaks, says }) => {
    // some that are in order run on the same server
    const chosen = choose(all, [breaks, noticed, 'mod_mu-read/ping', 'mod_mu-write/detect-log/request-node-id-space']);
    const outcomes = await replay(chosen, testServer(name), { workers: 1 });
    expect(outcomes.length).toBeGreaterThan(2);
    expect(different(outcomes).map((outcome) => [outcome.name, outcome.differences[0]?.lines[0]])).toEqual([
      [noticed, says],
    ]);
  });
});

test.concurrent('a state that the new panel does not know is said, not passed over', async () => {
  const names = ['mod_mu-read/access/ping-no-key', 'jobs/tool/reset-today-bandwidth'];
  const { places, ...panel } = newPanel();
  const nowhere = new Map([...places, ['checkNodeIp', { missing: 'nobody built it' }] as const]);
  const chosen = choose(all, [...names, 'mod_mu-read/access/address-free']);
  const outcomes = await replay(chosen, { ...panel, places: nowhere }, { workers: 1 });
  const setup = different(outcomes).filter(({ differences }) => differences[0]?.part === 'setup');
  expect(setup.map(({ differences }) => differences[0]?.lines)).toEqual([
    ['the new panel has nothing yet that runs jobs'],
    ['checkNodeIp = false cannot be set: nobody built it'],
  ]);
});

test.concurrent('the new panel gets the time that a recording waits', async () => {
  // the test server gets none: with it, the first test here would take minutes
  const quick = choose(all, ['mod_mu-read/limit-window']).map(({ data, steps }) => ({
    data,
    steps: steps.map((step) =>
      step.recording.waits === undefined ? step : { ...step, recording: { ...step.recording, waits: 0.7 } },
    ),
  }));
  const start = performance.now();
  expect(different(await replay(quick, { ...testServer(), isNewPanel: true }))).toEqual([]);
  // three times 0.7 seconds
  expect(performance.now() - start).toBeGreaterThan(2100);
});

test.concurrent('a setting that is taken away is back for the next recording, also after one that fails', async () => {
  const missing = choose(all, ['sub-request/log/setting-missing']);
  // the test server answers as it was recorded, so what is demanded here is different
  const fails = missing.map(({ data, steps }) => ({
    data,
    steps: steps.map((step) =>
      'answer' in step.recording
        ? { ...step, recording: { ...step.recording, answer: { ...step.recording.answer, status: 201 } } }
        : step,
    ),
  }));
  // one sets this setting, and the other is only found when it is as usual
  const others = choose(all, ['sub-request/log/agent-usual', 'sub-request/access/host-right']);
  const outcomes = await replay([...fails, ...others, ...missing], testServer(), { workers: 1 });
  expect(outcomes.map(({ name, differences }) => [name.replace('sub-request/', ''), differences.length])).toEqual([
    ['log/setting-missing', 1],
    ['access/host-right', 0],
    ['log/agent-usual', 0],
    ['log/setting-missing', 0],
  ]);
});

const folder = mkdtempSync(join(tmpdir(), 'panel-replay-test-'));
afterAll(() => {
  rmSync(folder, { recursive: true, force: true });
});

/** A server that only a test needs. */
const program = (name: string, text: string): string => {
  writeFileSync(join(folder, name), text);
  return join(folder, name);
};

test.concurrent('only from the new panel, a table that the old one does not have is accepted', async () => {
  // that it is a difference with the test server is one of its faults above
  const chosen = choose(all, [faults['new-table']?.breaks ?? '']);
  expect(different(await replay(chosen, { ...testServer('new-table'), isNewPanel: true }))).toEqual([]);
  expect(different(await replay(chosen, { ...testServer('other-table'), isNewPanel: true }))).toHaveLength(1);
});

test.concurrent('where less-strict.ts has an entry, the new panel may give the status in it and no other', async () => {
  const chosen = choose(all, ['mod_mu-read/limits/key-cleaned-2']);
  const requests = chosen.flatMap(({ steps }) => steps).reduce((sum, { recording }) => sum + recording.times, 0);
  // the same recordings three times, and each time the server has another answer for all of them
  const server = program(
    'three-answers.mjs',
    `import { createServer } from 'node:http';
     let asked = 0;
     const status = () => [200, 401, 500][Math.floor(asked++ / ${requests})];
     const server = createServer((_, response) => response.writeHead(status()).end()).listen(0, '127.0.0.1', () => {
       console.log(JSON.stringify({ msg: 'listening', port: server.address().port }));
     });`,
  );
  const three = [1, 2, 3].flatMap(() => chosen.map((chain) => ({ ...chain })));
  const outcomes = await replay(three, { ...testServer(), isNewPanel: true, server }, { workers: 1 });
  expect(firstLines(outcomes)).toEqual([
    undefined,
    // what the old panel answered
    'status: the old panel 401, the new one 401; 200 would do',
    'status: the old panel 401, the new one 500; 200 would do',
  ]);
});

/** The recordings in which less-strict.ts demands another answer, in full. */
const demanded = [
  'access/token-cleaned',
  'limits/token-6',
  'log/agent-script',
  'log/agent-link',
  'log/notify-messenger',
  'log/notify-messenger-again',
].map((name) => `sub-request/${name}`);

test.concurrent('where less-strict.ts demands another answer, what the old panel did is different', async () => {
  // the test server does exactly what is recorded
  const outcomes = await replay(choose(all, demanded), { ...testServer(), isNewPanel: true });
  const found = outcomes.map(({ name, differences }) => [
    name.replace('sub-request/', ''),
    ...differences.map(({ lines: [first] }) => first),
  ]);
  const file = [
    'header Content-Type',
    'header Content-Disposition: the old panel did not send it; the new one says "attachment; filename="SSPanel-UIM"; filename*=UTF-8\'\'SSPanel-UIM"',
  ];
  expect(found.map(([name, ...lines]) => [name, ...lines.slice(0, 2)])).toEqual([
    ['access/token-cleaned-script', ...file],
    ['access/token-cleaned-tag', ...file],
    ['access/token-cleaned-bold'],
    ['access/token-cleaned-inside'],
    ['access/token-cleaned-image'],
    ['access/token-cleaned-word', ...file],
    ['access/token-cleaned-nothing'],
    ['limits/token-6', ...file],
    ['log/agent-script', 'row subscribe_log id=1, column request_user_agent'],
    ['log/agent-link', 'row subscribe_log id=1, column request_user_agent'],
    ['log/notify-messenger', 'status: the old panel 200, the new one 500', expect.stringMatching(/^header/)],
    ['log/notify-messenger-again', 'status: the old panel 200, the new one 500', expect.stringMatching(/^header/)],
  ]);
});

const refusal = String.raw`{"ret":0,"msg":"\u8ba2\u9605\u94fe\u63a5\u65e0\u6548"}`;

test.concurrent('a refusal does not pass where the file is demanded, nor the file where a refusal is', async () => {
  const server = program(
    'refuses.mjs',
    `import { createServer } from 'node:http';
     const server = createServer((_, response) =>
       response.writeHead(200, ['Content-Type', 'application/json']).end(${JSON.stringify(refusal)}));
     server.listen(0, '127.0.0.1', () => {
       console.log(JSON.stringify({ msg: 'listening', port: server.address().port }));
     });`,
  );
  const outcomes = await replay(choose(all, demanded), { ...testServer(), isNewPanel: true, server });
  expect(different(outcomes).map(({ name }) => name.replace('sub-request/', ''))).toEqual([
    'log/agent-script',
    'log/agent-link',
    'log/notify-messenger',
    'log/notify-messenger-again',
  ]);
  for (const { remarks } of different(outcomes)) {
    expect(remarks).toContain('it is compared with what less-strict.ts demands, which is not what the old panel did');
  }
});

test.concurrent('a row that changes beside the refusal that is demanded is a difference', async () => {
  const module = (path: string): string => JSON.stringify(resolve(import.meta.dirname, '../../..', path));
  const server = program(
    'refuses-and-writes.mjs',
    `import { createServer } from 'node:http';
     import { loadConfig } from ${module('apps/api/src/config/config.ts')};
     import { inSession } from ${module('packages/db/src/tools.ts')};
     await inSession(loadConfig(process.env).database, (session) => new Promise((resolve) => {
       const server = createServer(async (_, response) => {
         await session.run("INSERT INTO subscribe_log (user_id, type) VALUES (20802, 'clash')");
         response.writeHead(200, ['Content-Type', 'application/json']).end(${JSON.stringify(refusal)});
       }).on('close', resolve);
       server.listen(0, '127.0.0.1', () => {
         console.log(JSON.stringify({ msg: 'listening', port: server.address().port }));
       });
     }));`,
  );
  const chosen = choose(all, ['sub-request/limits/token-6', 'sub-request/access/token-cleaned-bold']);
  const outcomes = await replay(chosen, { ...testServer(), isNewPanel: true, server }, { workers: 1 });
  expect(outcomes.map(({ differences }) => differences.map(({ lines: [first] }) => first))).toEqual([
    [expect.stringMatching(/^row subscribe_log id=1: the new panel added it, the old one did not$/)],
    [expect.stringMatching(/^row subscribe_log id=[0-9]+: the new panel added it, the old one did not$/)],
  ]);
});

test.concurrent('a server that does not start, and one that dies, end in a difference and not in a wait', async () => {
  const chosen = choose(all, ['mod_mu-read/ping', 'mod_mu-read/detect-rules']);
  const broken = await replay(chosen, { ...testServer(), server: program('broken.mjs', 'throw new Error("no way");') });
  for (const said of firstLines(broken)) expect(said).toMatch(/^the server did not start; it said: .*no way/);
  // it has ended before its last words arrive, as on a busy machine
  const late = program(
    'late.mjs',
    `import { spawn } from 'node:child_process';
     spawn(process.execPath, ['-e', 'setTimeout(() => console.error("last words"), 300)'], { stdio: 'inherit' });
     process.exit(1);`,
  );
  const unheard = await replay(chosen, { ...testServer(), server: late });
  for (const said of firstLines(unheard)) expect(said).toBe('the server did not start; it said: last words');
  const dying = program(
    'dying.mjs',
    `import { createServer } from 'node:net';
     const server = createServer(() => process.exit(1)).listen(0, '127.0.0.1', () => {
       console.log(JSON.stringify({ msg: 'listening', port: server.address().port }));
     });`,
  );
  const died = await replay(chosen, { ...testServer(), server: dying }, { workers: 1 });
  for (const said of firstLines(died)) expect(said).toMatch(/^status: the old panel 200, from the new one no answer: /);
});
