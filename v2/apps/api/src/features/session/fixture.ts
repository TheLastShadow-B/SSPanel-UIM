import { single } from '@panel/contract';
import { testDatabase } from '@panel/db/testing';
import { z } from 'zod';
import type { Feature } from '../../routing/feature.ts';
import { defineRoute } from '../../routing/route.ts';
import { testApp, testConfig, testRedis, type TestApp, type TestOptions } from '../../testing/harness.ts';
import { addAccount, Visitor } from '../../testing/visitor.ts';
import { session } from './index.ts';

const ok = { 200: { description: 'It worked', schema: single(z.literal(true)) } };
const done = { status: 200, body: { data: true } } as const;

/** One address of each kind that others will add, to see who is let in. */
export const elsewhere: Feature = {
  name: 'elsewhere',
  routes: [
    defineRoute({ method: 'get', path: '/api/v1/me/x', access: 'customer', summary: 'Mine', answers: ok }, () => done),
    defineRoute({ method: 'post', path: '/api/v1/me/x', access: 'customer', summary: 'Do', answers: ok }, () => done),
    defineRoute(
      {
        method: 'get',
        path: '/api/v1/admin/x',
        access: { module: 'secrets', level: 'edit' },
        summary: 'The most that can be granted',
        answers: ok,
      },
      () => done,
    ),
  ],
};

export const config = (more: Readonly<Record<string, string>> = {}) =>
  testConfig({ PANEL_TRUSTED_PROXIES: '127.0.0.1', ...more });

/** The panel with a database and a Redis of its own. Call it once, at the top of a test file. */
export async function testPanel() {
  const [{ database, options }, redis] = await Promise.all([testDatabase(), testRedis()]);
  const start = (more: Partial<TestOptions> = {}, without?: 'without Redis'): TestApp =>
    testApp({ features: [session, elsewhere], database, ...(!without && { redis }), config: config(), ...more });
  const panel = start();
  const db = database.unit();
  return {
    ...panel,
    db,
    database,
    options,
    redis,
    /** The same panel again, with other settings or without a part of it. */
    start,
    visitor: (address?: string) => new Visitor(panel.app, address),
    account: (more?: Parameters<typeof addAccount>[1]) => addAccount(database, more),
    /** Signs a new account in, with a browser of its own. */
    signedIn: async (more: Parameters<typeof addAccount>[1] = {}, remember = false) => {
      const account = await addAccount(database, more);
      const visitor = new Visitor(panel.app);
      const response = await visitor.signIn(account.email, { remember });
      if (response.status !== 200) throw new Error(`could not sign in: ${await response.text()}`);
      return { ...account, visitor, response };
    },
    /** Puts a setting into the table `config`; without a value the row goes away. */
    set: async (item: string, value?: string): Promise<void> => {
      await db.deleteFrom('config').where('item', '=', item).execute();
      if (value !== undefined) await db.insertInto('config').values({ item, value }).execute();
    },
    sessionsOf: (id: string) => db.selectFrom('session').selectAll().where('user_id', '=', id).orderBy('id').execute(),
  };
}
