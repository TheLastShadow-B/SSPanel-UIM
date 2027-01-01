import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fixedClock, systemClock } from '@panel/core';
import { testDatabase } from '@panel/db/testing';
import { afterAll, expect, test } from 'vitest';
import { health } from '../features/health/index.ts';
import { createLog } from '../log/log.ts';
import { testApp } from '../testing/harness.ts';
import { panelName } from './panel-name.ts';
import { createWeb } from './web.ts';

const folder = mkdtempSync(join(tmpdir(), 'panel-web-'));
afterAll(() => {
  rmSync(folder, { recursive: true, force: true });
});
for (const name of ['customer', 'admin']) {
  mkdirSync(join(folder, name, 'assets'), { recursive: true });
  writeFileSync(join(folder, name, 'index.html'), `<title>x</title><p>the page of ${name}</p>`);
  writeFileSync(join(folder, name, 'assets', `${name}-1a2b.js`), `'${name}'`);
}

const { app, logged } = testApp({ features: [health], web: await createWeb(folder, () => Promise.resolve('Panel')) });
const ask = async (path: string, init?: RequestInit): Promise<[number, string]> => {
  const response = await app.request(path, init);
  return [response.status, await response.text()];
};

test('customers get their app under / and the operator theirs under /admin/', async () => {
  for (const path of ['/', '/billing', '/administration']) {
    expect(await ask(path)).toEqual([200, expect.stringContaining('the page of customer')]);
  }
  for (const path of ['/admin', '/admin/', '/admin/nodes?q=hk']) {
    expect(await ask(path)).toEqual([200, expect.stringContaining('the page of admin')]);
  }
  expect(await ask('/assets/customer-1a2b.js')).toEqual([200, `'customer'`]);
  expect(await ask('/admin/assets/admin-1a2b.js')).toEqual([200, `'admin'`]);
  expect((await ask('/assets/admin-1a2b.js'))[0]).toBe(404);
  expect((await app.request('/')).headers.get('content-security-policy')).toContain("default-src 'none'");
});

test('a page is only read', async () => {
  const head = await app.request('/', { method: 'HEAD' });
  expect([head.status, head.body]).toEqual([200, null]);
  expect(Number(head.headers.get('content-length'))).toBeGreaterThan(0);
  expect((await ask('/', { method: 'POST' }))[0]).toBe(405);
});

test('an address of the API or of programs is never answered with a page', async () => {
  expect((await ask('/api/v1/health'))[0]).toBe(200);
  for (const path of ['/api', '/api/v1/nothing', '/mod_mu/users', '/sub/abc', '/payment/notify/x', '/callback/x']) {
    const response = await app.request(path);
    expect([path, response.status, response.headers.get('content-type')]).toEqual([
      path,
      404,
      'application/problem+json',
    ]);
  }
});

test('the log says which app it was, and not which address', async () => {
  await ask('/reset/a-secret-token');
  await ask('/admin/customers');
  expect(logged()).toContain('"route":"/*","status":200');
  expect(logged()).toContain('"route":"/admin/*","status":200');
  expect(logged()).not.toContain('a-secret-token');
});

test('without the folder the API works alone', async () => {
  const alone = testApp({ features: [health] }).app;
  expect((await alone.request('/api/v1/health')).status).toBe(200);
  expect((await alone.request('/')).status).toBe(404);
});

test('a folder that holds no apps is refused', async () => {
  await expect(createWeb(join(folder, 'customer'), () => Promise.resolve('Panel'))).rejects.toThrow(
    'customer/index.html cannot be read',
  );
});

const start = new Date('2027-01-01T00:00:00Z');
const quiet = createLog(fixedClock(start), 'silent');

test('the name of the panel is the setting app_name, and a new one counts within ten seconds', async () => {
  const { database } = await testDatabase();
  const realTime = fixedClock(start);
  const web = await createWeb(folder, panelName({ database, log: quiet, clock: fixedClock(start), realTime }));
  const titles = async (): Promise<string[]> => {
    const pages = await Promise.all(['/', '/admin/nodes'].map((path) => web(new Request(`https://x.example${path}`))));
    return Promise.all(
      pages.map(async ({ response }) => /<title>(.*)<\/title>/.exec(await response.text())?.[1] ?? ''),
    );
  };
  const rename = (value: string) =>
    database.unit().updateTable('config').set({ value }).where('item', '=', 'app_name').execute();
  expect(await titles()).toEqual(['SSPanel-UIM', 'SSPanel-UIM']);
  await rename('咖啡 & <b>');
  realTime.advance(9_999);
  expect(await titles()).toEqual(['SSPanel-UIM', 'SSPanel-UIM']);
  realTime.advance(1);
  expect(await titles()).toEqual(['咖啡 &amp; &lt;b&gt;', '咖啡 &amp; &lt;b&gt;']);
  await rename(' ');
  realTime.advance(10_000);
  expect(await titles()).toEqual(['SSPanel-UIM', 'SSPanel-UIM']);
});

/** A name that is read from a database which counts the questions, and answers as the test says. */
async function watched(): Promise<{
  readonly name: () => Promise<string>;
  readonly clock: ReturnType<typeof fixedClock>;
  readonly realTime: ReturnType<typeof fixedClock>;
  readonly questions: () => number;
  /** From now on a question ends with this, or never. */
  readonly answerWith: (answer: (() => Promise<never>) | null) => void;
}> {
  const { database } = await testDatabase();
  const unit = database.unit();
  await unit.updateTable('config').set({ value: 'Known' }).where('item', '=', 'app_name').execute();
  const [clock, realTime] = [fixedClock(start), fixedClock(start)];
  let questions = 0;
  let given: (() => Promise<never>) | null = null;
  const counted = unit.withPlugin({
    transformQuery: ({ node }) => {
      questions++;
      return node;
    },
    transformResult: ({ result }) => given?.() ?? Promise.resolve(result),
  });
  return {
    name: panelName({ log: quiet, clock, realTime, database: { ...database, unit: () => counted } }),
    clock,
    realTime,
    questions: () => questions,
    answerWith: (answer) => {
      given = answer;
    },
  };
}

test('all pages together ask the database for the name once in ten seconds', async () => {
  const { name, clock, realTime, questions } = await watched();
  const many = (): Promise<string[]> => Promise.all(Array.from({ length: 50 }, name));
  expect(new Set(await many())).toEqual(new Set(['Known']));
  expect(new Set(await many())).toEqual(new Set(['Known']));
  expect(questions()).toBe(1);
  realTime.advance(10_000);
  await many();
  expect(questions()).toBe(2);
  // the clock of a local copy stands still until somebody moves it, in either direction
  clock.advance(-10_000);
  await many();
  expect(questions()).toBe(3);
});

test('a page opens without the database, with the last name, and a database that fails is not asked more often', async () => {
  const { name, realTime, questions, answerWith } = await watched();
  expect(await name()).toBe('Known');
  answerWith(() => Promise.reject(new Error('away')));
  realTime.advance(10_000);
  for (let page = 0; page < 5; page++) expect(await name()).toBe('Known');
  realTime.advance(9_999);
  expect(await name()).toBe('Known');
  expect(questions()).toBe(2);
  realTime.advance(1);
  expect(await name()).toBe('Known');
  expect(questions()).toBe(3);
});

test('a database that does not answer is asked once, and holds pages up for a second and no longer', async () => {
  const { name, realTime, questions, answerWith } = await watched();
  expect(await name()).toBe('Known');
  const silence = Promise.withResolvers<never>();
  answerWith(() => silence.promise);
  realTime.advance(10_000);
  const begun = systemClock.now().getTime();
  expect(await Promise.all([name(), name()])).toEqual(['Known', 'Known']);
  const firstSecond = systemClock.now().getTime();
  for (let minute = 0; minute < 10; minute++) {
    realTime.advance(60_000);
    expect(await name()).toBe('Known');
  }
  const atOnce = systemClock.now().getTime() - firstSecond;
  expect(firstSecond - begun).toBeGreaterThan(900);
  expect(atOnce).toBeLessThan(900);
  expect(questions()).toBe(2);
  // once it has ended, the next page asks again
  answerWith(null);
  silence.reject(new Error('away'));
  await new Promise((done) => setTimeout(done, 0));
  expect(await name()).toBe('Known');
  expect(questions()).toBe(3);
});
