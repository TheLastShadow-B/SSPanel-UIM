import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { loadDataset, parseDataset } from '@panel/db/tools';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { z } from 'zod';
import { nameOf } from '../../routing/faults.ts';
import { Visitor } from '../../testing/visitor.ts';
import { features } from '../index.ts';
import { storedPassword } from '../../testing/stored.ts';
import { config, testPanel } from './fixture.ts';

const { db, options, start } = await testPanel();
const folder = mkdtempSync(join(tmpdir(), 'panel-secrets-'));
afterAll(() => {
  rmSync(folder, { recursive: true, force: true });
});

/** The made-up data is asked for as a program: nothing here may import from tools/. */
const tool = resolve(import.meta.dirname, '../../../../../tools/dataset/src');
const canaries = z
  .object({ canaries: z.array(z.object({ text: z.string() })) })
  .parse(JSON.parse(readFileSync(join(tool, 'canaries.json'), 'utf8')))
  .canaries.map(({ text }) => text);

/** The password of an account holds the canary of passwords, so it is recognised wherever it turns up. */
const passwordOf = (id: string): string => `canary-pass-${id}`;
const secondStep = ['1', '2'];
/** Every kind of account of that data; the notes in customers.ts say what each one is. */
const kinds = ['1', '2', '3', '5', '6', '7', '8', '13', '17', '19', '28', '29', '31', '34', '35', '301'];
/** This one keeps the text of the made-up data, which is no hash. */
const unreadable = '4';
const hashes = new Map<string, string>();

beforeAll(async () => {
  const file = join(folder, 'dataset.json');
  await promisify(execFile)(process.execPath, [join(tool, 'main.ts'), '1', 'small', file]);
  await loadDataset(options, parseDataset(JSON.parse(readFileSync(file, 'utf8'))));
  for (const id of kinds) {
    const pass = await storedPassword(passwordOf(id));
    hashes.set(id, pass);
    await db.updateTable('user').set({ pass }).where('id', '=', id).execute();
  }
}, 60_000);

test('no password, hash, token, cookie or address gets into a log or an answer', async () => {
  expect(canaries.length).toBeGreaterThan(10);
  const { app, logged } = start({ features, config: config({ PANEL_PASSWORD_SALT: 'canary-config-salt' }) });
  const broken = start({ features, database: {} });
  const answers: string[] = [];
  const secrets = new Set<string>([...canaries, ...hashes.values()]);
  const onlyForLogs = new Set<string>();
  const statuses = new Set<number>();
  const people = await db
    .selectFrom('user')
    .select(['id', 'email', 'is_banned'])
    .where('id', 'in', [...kinds, unreadable])
    .execute();
  expect(people).toHaveLength(kinds.length + 1);

  const keep = async (visitor: Visitor, response: Response): Promise<void> => {
    statuses.add(response.status);
    // the one place where the token belongs
    const headers = [...response.headers].filter(([name]) => name !== 'set-cookie');
    answers.push(`${response.status} ${JSON.stringify(headers)} ${await response.text()}`);
    if (visitor.cookie !== '') secrets.add(visitor.token);
    // the number of the browser and the marks; the days between them are no secret
    for (const part of visitor.known.split(/[=.]/).filter(({ length }) => length === 22)) secrets.add(part);
    if (visitor.csrf !== '') onlyForLogs.add(visitor.csrf);
  };

  for (const { id, email } of people) {
    const someone = new Visitor(app, `198.51.100.${Number(id) % 200}`);
    someone.browser = `Browser of ${id}, made up`;
    secrets.add(someone.address).add(someone.browser);
    onlyForLogs.add(email);
    await keep(someone, await someone.signIn(email, { password: `${passwordOf(id)} wrong` }));
    const response = await someone.signIn(email, { password: passwordOf(id) });
    const expected = secondStep.includes(id) ? 403 : id === unreadable ? 401 : 200;
    expect([id, response.status]).toEqual([id, expected]);
    await keep(someone, response);

    // signing out comes last, so that every other address sees somebody who is signed in
    const routes = features.flatMap((feature) => feature.routes ?? []);
    const [ends, others] = [
      routes.filter(({ method }) => method === 'delete'),
      routes.filter(({ method }) => method !== 'delete'),
    ];
    for (const target of [app, broken.app]) {
      for (const route of target === app ? [...others, ...ends] : routes) {
        const path = route.path.replaceAll(/\{[^}]*\}/g, '1');
        const asked = new Visitor(target, someone.address);
        Object.assign(asked, {
          browser: someone.browser,
          cookie: someone.cookie,
          known: someone.known,
          csrf: someone.csrf,
        });
        const isSignIn = nameOf(route) === 'POST /api/v1/session';
        const body = isSignIn ? { email, password: `${passwordOf(id)} again` } : route.body ? {} : undefined;
        await keep(asked, await asked.send(route.method.toUpperCase(), path, body));
      }
    }
    // the addresses of nodes too, as somebody who is signed in and has no key of a node would ask them
    for (const { prefix, routes: raw } of features.flatMap((feature) => feature.raw ?? [])) {
      for (const { method, path } of raw) {
        const address = (prefix + path).replaceAll(/\{[^}]*\}/g, '1');
        await keep(someone, await someone.send(method.toUpperCase(), address, method === 'get' ? undefined : {}));
      }
    }
    const nonsense = { 'content-type': 'application/json' };
    await keep(
      someone,
      await app.request('/api/v1/session', {
        method: 'POST',
        body: `{"password": "${passwordOf(id)}`,
        headers: { ...someone.from, ...nonsense },
      }),
    );
  }

  expect([...statuses].sort()).toEqual([200, 204, 400, 401, 403, 503]);
  const logs = logged() + broken.logged();
  expect(logs).toContain('"route":"/api/v1/session","status":200');
  expect(logs).toContain('cannot be read');
  expect(logs).toContain('ECONNREFUSED');
  const text = answers.join('\n');
  expect(text).toContain('"csrf_token"');
  for (const secret of secrets) {
    expect(secret.length).toBeGreaterThan(5);
    expect([secret, logs.includes(secret), text.includes(secret)]).toEqual([secret, false, false]);
  }
  for (const secret of onlyForLogs) expect([secret, logs.includes(secret)]).toEqual([secret, false]);
});
