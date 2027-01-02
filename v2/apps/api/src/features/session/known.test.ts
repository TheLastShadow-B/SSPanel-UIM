import { describe, expect, test } from 'vitest';
import { problemOf, Visitor } from '../../testing/visitor.ts';
import { storedPassword } from '../../testing/stored.ts';
import { config, testPanel } from './fixture.ts';

const { db, start, account } = await testPanel();
const minute = 60_000;
const day = 24 * 60 * minute;
const tooMany = '429 too_many_requests';
const wrong = '401 wrong_email_or_password';

/** The panel with a clock of its own, and somebody whose browser signed in to an account and out again. */
async function known() {
  const { app, clock } = start();
  const visitor = (address?: string) => new Visitor(app, address);
  const { id, email } = await account();
  const owner = visitor();
  expect((await owner.signIn(email)).status).toBe(200);
  expect((await owner.send('DELETE', '/api/v1/session')).status).toBe(204);
  const fail = async (who: Visitor, typed: string, times: number): Promise<void> => {
    for (let i = 0; i < times; i++) expect(await problemOf(await who.signIn(typed, { password: 'x' }))).toBe(wrong);
  };
  return { id, email, owner, visitor, clock, fail };
}

describe('a browser that has signed in to the account before', () => {
  test('gets a cookie that says so for 180 days, and keeps it when it signs out', async () => {
    const { app } = start();
    const { email, id } = await account();
    const someone = new Visitor(app);
    const response = await someone.signIn(email);
    const [, line = '', ...more] = response.headers.getSetCookie();
    expect(more).toEqual([]);
    expect(line).toMatch(
      /^__Host-known=[\w-]{22}\.20484\.[\w-]{22}; Max-Age=15552000; Path=\/; Secure; HttpOnly; SameSite=Lax$/,
    );
    expect(line).not.toContain(email);
    expect(someone.known.split(/[=.]/)).not.toContain(id);
    const out = await someone.send('DELETE', '/api/v1/session');
    expect(out.headers.getSetCookie().join('\n')).not.toContain('known');
    expect(someone.known).not.toBe('');
  });

  test('gets in when others have used up what the account and the address may do', async () => {
    const { email, owner, visitor, fail } = await known();
    // 5 for this account from this address, 20 for the account, 50 from the address
    const neighbour = visitor(owner.address);
    await fail(neighbour, email, 5);
    for (let i = 0; i < 3; i++) await fail(visitor(), email, 5);
    for (let i = 0; i < 45; i++) await fail(neighbour, `nobody-${i}-${email}`, 1);
    expect(await problemOf(await neighbour.signIn(email))).toBe(tooMany);
    expect(await problemOf(await visitor().signIn(email))).toBe(tooMany);

    expect((await owner.signIn(email)).status).toBe(200);
    // and from wherever it is
    owner.address = '192.0.2.40';
    expect((await owner.signIn(email)).status).toBe(200);
  });

  test('gets in while its neighbours have three tries under way all the time', async () => {
    const { email, owner, visitor } = await known();
    // slow enough that they are still at it while everybody else arrives
    const slow = await account({ pass: await storedPassword('x', 11) });
    const neighbours = Array.from({ length: 6 }, () => visitor(owner.address).signIn(slow.email));
    expect((await owner.signIn(email)).status).toBe(200);
    expect((await Promise.all(neighbours)).filter(({ status }) => status === 429)).toHaveLength(3);
  });

  test('has 5 failures in 15 minutes of its own, wherever it is, and they count for nobody else', async () => {
    const { email, owner, visitor, clock, fail } = await known();
    const second = visitor();
    await second.signIn(email);
    await fail(owner, email, 3);
    owner.address = '192.0.2.41';
    await fail(owner, email, 2);
    const refused = await owner.signIn(email);
    expect([await problemOf(refused), refused.headers.get('retry-after')]).toEqual([tooMany, '900']);
    // another browser of the same person, and somebody at the same address
    expect((await second.signIn(email)).status).toBe(200);
    expect((await visitor(owner.address).signIn(email)).status).toBe(200);
    clock.advance(15 * minute);
    expect((await owner.signIn(email)).status).toBe(200);
  });

  test('stays known when the password changes, and however the email address is written', async () => {
    const { id, email, owner, visitor, fail } = await known();
    const pass = await storedPassword('new one');
    await db.updateTable('user').set({ pass }).where('id', '=', id).execute();
    for (let i = 0; i < 4; i++) await fail(visitor(), email, 5);
    expect((await owner.signIn(` ${email.toUpperCase()}`, { password: 'new one' })).status).toBe(200);
  });

  test('is known to an account with a new email address after the next sign-in', async () => {
    const { id, owner, visitor, fail } = await known();
    const email = `new-${id}@example.com`;
    await db.updateTable('user').set({ email }).where('id', '=', id).execute();
    expect((await owner.signIn(email)).status).toBe(200);
    for (let i = 0; i < 4; i++) await fail(visitor(), email, 5);
    expect((await owner.signIn(email)).status).toBe(200);
  });

  test('is known to an account whose address is stored with capital letters', async () => {
    const { visitor, fail } = await known();
    const { email } = await account({ email: 'Big.Letters@Example.com' });
    const owner = visitor();
    expect((await owner.signIn('big.letters@example.com')).status).toBe(200);
    for (let i = 0; i < 4; i++) await fail(visitor(), email, 5);
    expect((await owner.signIn(email)).status).toBe(200);
  });

  test('is known for 180 days, counted by the panel, and each sign-in begins them anew', async () => {
    const { email, owner, visitor, clock, fail } = await known();
    const lock = async (): Promise<void> => {
      for (let i = 0; i < 4; i++) await fail(visitor(), email, 5);
      expect(await problemOf(await visitor().signIn(email))).toBe(tooMany);
    };
    const old = owner.known;
    clock.advance(100 * day);
    expect((await owner.signIn(email)).status).toBe(200);
    clock.advance(180 * day);
    await lock();
    expect((await owner.signIn(email)).status).toBe(200);
    // the browser that never came back, although it did not throw the cookie away
    const copy = visitor();
    copy.known = old;
    expect(await problemOf(await copy.signIn(email))).toBe(tooMany);
  });

  test('has 20 failures in 15 minutes together with all others that are known to the account', async () => {
    const { email, visitor, clock, fail } = await known();
    // somebody who makes up as many browsers for an account of their own as they like
    const browsers = Array.from({ length: 6 }, () => visitor());
    for (const browser of browsers) expect((await browser.signIn(email)).status).toBe(200);
    for (const browser of browsers.slice(0, 5)) await fail(browser, email, 4);
    for (const browser of browsers) expect(await problemOf(await browser.signIn(email))).toBe(tooMany);
    // nobody else is touched by it, and no browser that is known to another account
    expect((await visitor().signIn(email)).status).toBe(200);
    const another = await account();
    const stranger = visitor();
    for (let i = 0; i < 2; i++) expect((await stranger.signIn(another.email)).status).toBe(200);
    clock.advance(15 * minute);
    for (const browser of browsers) expect((await browser.signIn(email)).status).toBe(200);
  });

  test('is known to five accounts, and the one that signed in longest ago is dropped', async () => {
    const { email, owner, visitor, fail } = await known();
    const others = await Promise.all(Array.from({ length: 5 }, () => account()));
    for (const other of others.slice(0, 4)) expect((await owner.signIn(other.email)).status).toBe(200);
    for (let i = 0; i < 4; i++) await fail(visitor(), email, 5);
    // the account is the oldest of five now, and becomes the newest
    expect((await owner.signIn(email)).status).toBe(200);
    for (const other of others) expect((await owner.signIn(other.email)).status).toBe(200);
    expect(await problemOf(await owner.signIn(email))).toBe(tooMany);
  });
});

describe('that cookie', () => {
  test('gives no access: without the password it is worth nothing', async () => {
    const { id, email, owner } = await known();
    expect(await owner.status()).toBe(401);
    expect(await problemOf(await owner.signIn(email, { password: 'x' }))).toBe(wrong);
    const device = { userid: Number(id), type: 'totp', body: '{}', created_at: '2026-01-01 00:00:00' };
    await db.insertInto('mfa_devices').values(device).execute();
    expect(await problemOf(await owner.signIn(email))).toBe('403 second_step_required');
  });

  test('made up, changed, of another account or of another panel makes nobody known', async () => {
    const { email, owner, visitor, fail } = await known();
    const attacker = visitor();
    await attacker.signIn((await account()).email);
    const elsewhere = new Visitor(start({ config: config({ PANEL_KEY: 'another key' }) }).app);
    await elsewhere.signIn(email);
    for (let i = 0; i < 4; i++) await fail(visitor(), email, 5);

    const [name = '', own = ''] = owner.known.split('=');
    const [number = '', day = '', mark = ''] = own.split('.');
    const [mine = '', , foreign = ''] = (attacker.known.split('=')[1] ?? '').split('.');
    const last = (text: string): string => text.slice(0, -1) + (text.endsWith('A') ? 'Q' : 'A');
    for (const value of [
      `${mine}.${day}.${foreign}`,
      `${mine}.${day}.${mark}`,
      `${number}.${day}.${foreign}`,
      `${last(number)}.${day}.${mark}`,
      `${number}.${day}.${last(mark)}`,
      `${number}.${Number(day) + 1}.${mark}`,
      `${number}.${mark}`,
      elsewhere.known.split('=')[1] ?? '',
      number,
      '',
    ]) {
      const thief = visitor();
      thief.known = `${name}=${value}`;
      expect([value, await problemOf(await thief.signIn(email))]).toEqual([value, tooMany]);
    }
    expect((await owner.signIn(email)).status).toBe(200);
  });
});
