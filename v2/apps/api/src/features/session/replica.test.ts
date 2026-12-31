import type { Database, Unit } from '@panel/db';
import { testDatabase } from '@panel/db/testing';
import { expect, test } from 'vitest';
import { problemOf, Visitor } from '../../testing/visitor.ts';
import { storedPassword } from '../../testing/stored.ts';
import { testPanel } from './fixture.ts';

const { db, database, start, account } = await testPanel();
/** What a server for reading still has: the accounts as they were, and none of the sessions that began since. */
const old = (await testDatabase()).database;

/**
 * Stands for a database with a server for reading that is behind. A unit reads from the old state until it asks for
 * the newest one; everything that it writes goes to the server that is written to.
 */
const behind: Partial<Database> = {
  unit: (how) =>
    how?.newest === true
      ? database.unit(how)
      : new Proxy<Unit>(database.unit(), {
          get: (target, name): unknown => {
            const unit = name === 'selectFrom' ? old.unit() : target;
            const value: unknown = Reflect.get(unit, name, unit);
            return typeof value === 'function' ? (value.bind(unit) as unknown) : value;
          },
        }),
};
const { app } = start({ database: behind });

/** Copies an account, and its sessions if there are any, to the server for reading. After that it falls behind. */
async function copy(id: string): Promise<void> {
  const unit = old.unit();
  for (const row of await db.selectFrom('user').selectAll().where('id', '=', id).execute()) {
    await unit.insertInto('user').values(row).execute();
  }
  for (const row of await db.selectFrom('session').selectAll().where('user_id', '=', id).execute()) {
    await unit.insertInto('session').values(row).execute();
  }
}

/** Somebody who is signed in, on both servers. */
async function signedIn(more: Parameters<typeof account>[0] = {}) {
  const { id, email } = await account(more);
  const someone = new Visitor(app);
  expect((await someone.signIn(email)).status).toBe(200);
  await copy(id);
  const get = async (path: string): Promise<string> => problemOf(await someone.send('GET', path));
  return { id, email, someone, get };
}

test('a server for reading that is behind: the stand-in really is', async () => {
  const { id } = await signedIn();
  await db.updateTable('user').set({ is_banned: 1 }).where('id', '=', id).execute();
  const read = async (unit: Unit | undefined) =>
    (await unit?.selectFrom('user').select('is_banned').where('id', '=', id).executeTakeFirst())?.is_banned;
  expect([await read(behind.unit?.()), await read(behind.unit?.({ newest: true }))]).toEqual([0, 1]);
});

test('a server for reading that is behind: a session counts from the moment it begins, and no longer when it ended', async () => {
  const { id, email } = await account();
  await copy(id);
  const fresh = new Visitor(app);
  expect((await fresh.signIn(email)).status).toBe(200);
  expect(await fresh.status()).toBe(200);

  const { someone } = await signedIn();
  const { cookie } = someone;
  expect((await someone.send('DELETE', '/api/v1/session')).status).toBe(204);
  someone.cookie = cookie;
  expect(await someone.status()).toBe(401);
});

test('a server for reading that is behind: a ban counts at once', async () => {
  const { id, someone, get } = await signedIn();
  await db.updateTable('user').set({ is_banned: 1, banned_reason: 'x' }).where('id', '=', id).execute();
  expect(await get('/api/v1/me/x')).toBe('403 account_banned');
  expect((await someone.session()).account).toMatchObject({ banned: true, banned_reason: 'x' });
});

test('a server for reading that is behind: a new password counts at once, and the old one no longer', async () => {
  const { id, email, someone } = await signedIn();
  await db
    .updateTable('user')
    .set({ pass: await storedPassword('new one') })
    .where('id', '=', id)
    .execute();
  expect(await someone.status()).toBe(401);
  expect((await new Visitor(app).signIn(email)).status).toBe(401);
  expect((await new Visitor(app).signIn(email, { password: 'new one' })).status).toBe(200);
});

test('a server for reading that is behind: an operator who is one no longer has no module at once', async () => {
  const { id, someone, get } = await signedIn({ is_admin: 1 });
  expect(await get('/api/v1/admin/x')).toBe('200');
  await db.updateTable('user').set({ is_admin: 0 }).where('id', '=', id).execute();
  expect(await get('/api/v1/admin/x')).toBe('403 insufficient_scope');
  expect((await someone.session()).account.operator).toBe(false);
});

test('a server for reading that is behind: a second step counts from the moment it is there', async () => {
  const { id, email } = await account();
  await copy(id);
  const device = { userid: Number(id), type: 'totp', body: '{}', created_at: '2026-01-01 00:00:00' };
  await db.insertInto('mfa_devices').values(device).execute();
  expect(await problemOf(await new Visitor(app).signIn(email))).toBe('403 second_step_required');
});
