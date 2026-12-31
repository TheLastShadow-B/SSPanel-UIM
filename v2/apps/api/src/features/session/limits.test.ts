import { describe, expect, test } from 'vitest';
import { password, problemOf, Visitor } from '../../testing/visitor.ts';
import { testPanel } from './fixture.ts';

const { db, redis, start, account } = await testPanel();
const minute = 60_000;
const tooMany = '429 too_many_requests';
const wrong = '401 wrong_email_or_password';

/** The panel, with a clock of its own, so that the tests do not move each other's time. */
function panel() {
  const { app, clock } = start();
  return { clock, visitor: (address?: string) => new Visitor(app, address) };
}

async function fail(visitor: Visitor, email: string, times: number): Promise<void> {
  for (let i = 0; i < times; i++) expect(await problemOf(await visitor.signIn(email, { password: 'x' }))).toBe(wrong);
}

/** How many of these answers there are of each kind. */
async function count(answers: readonly Promise<Response>[]): Promise<Record<string, number>> {
  const kinds = await Promise.all(answers.map(async (one) => problemOf(await one)));
  return Object.fromEntries([...Map.groupBy(kinds, (kind) => kind)].map(([kind, all]) => [kind, all.length]));
}

describe('one account from one address', () => {
  test('after 5 failures the right password is refused too, and only there', async () => {
    const { visitor } = panel();
    const [{ email }, other] = [await account(), await account()];
    const someone = visitor();
    await fail(someone, email, 5);
    const refused = await someone.signIn(email);
    expect(refused.headers.get('retry-after')).toBe('900');
    expect(await problemOf(refused)).toBe(tooMany);
    expect(await problemOf(await someone.signIn(email.toUpperCase()))).toBe(tooMany);
    expect((await someone.signIn(other.email)).status).toBe(200);
    expect((await visitor().signIn(email)).status).toBe(200);
  });

  test('opens again as the failures get older than 15 minutes, one by one', async () => {
    const { visitor, clock } = panel();
    const { email } = await account();
    const someone = visitor();
    await fail(someone, email, 2);
    clock.advance(10 * minute);
    await fail(someone, email, 3);
    clock.advance(5 * minute - 1);
    const refused = await someone.signIn(email);
    expect([refused.status, refused.headers.get('retry-after')]).toEqual([429, '1']);
    clock.advance(1);
    // the first two are over; a refused try did not count
    await fail(someone, email, 2);
    const again = await someone.signIn(email);
    expect([again.status, again.headers.get('retry-after')]).toEqual([429, '600']);
    clock.advance(10 * minute);
    expect((await someone.signIn(email)).status).toBe(200);
  });

  test('a success forgets its failures, and no others', async () => {
    const { visitor } = panel();
    const { email } = await account();
    const [someone, elsewhere] = [visitor(), visitor()];
    await fail(elsewhere, email, 5);
    for (let round = 0; round < 6; round++) {
      await fail(someone, email, 4);
      expect((await someone.signIn(email)).status).toBe(200);
    }
    expect(await problemOf(await elsewhere.signIn(email))).toBe(tooMany);
  });

  test('30 requests at the same moment get no more than 5 tries', async () => {
    const { visitor } = panel();
    const { email } = await account();
    const someone = visitor();
    const answers = Array.from({ length: 30 }, () => someone.signIn(email, { password: 'x' }));
    expect(await count(answers)).toEqual({ [wrong]: 5, [tooMany]: 25 });
    expect(await problemOf(await someone.signIn(email))).toBe(tooMany);
  });
});

describe('one account from everywhere', () => {
  test('after 20 failures the right password is refused from a new address too, until 15 minutes are over', async () => {
    const { visitor, clock } = panel();
    const { email } = await account();
    for (let i = 0; i < 5; i++) await fail(visitor(), email, 4);
    expect(await problemOf(await visitor().signIn(email))).toBe(tooMany);
    clock.advance(15 * minute - 1);
    expect(await problemOf(await visitor().signIn(email))).toBe(tooMany);
    clock.advance(1);
    expect((await visitor().signIn(email)).status).toBe(200);
  });

  test('30 requests at the same moment from 30 addresses get no more than 20 tries', async () => {
    const { visitor } = panel();
    const { email } = await account();
    const answers = Array.from({ length: 30 }, () => visitor().signIn(email, { password: 'x' }));
    expect(await count(answers)).toEqual({ [wrong]: 20, [tooMany]: 10 });
  });
});

describe('one address', () => {
  test('after 50 failures nobody signs in from it, until 15 minutes are over', async () => {
    const { visitor, clock } = panel();
    const { email } = await account();
    const someone = visitor();
    for (let i = 0; i < 50; i++) await fail(someone, `nobody-${i}@example.com`, 1);
    expect(await problemOf(await someone.signIn(email))).toBe(tooMany);
    expect((await visitor().signIn(email)).status).toBe(200);
    clock.advance(15 * minute);
    expect((await someone.signIn(email)).status).toBe(200);
  });

  test('70 requests at the same moment for 70 accounts get no more than 50 tries', async () => {
    const { visitor } = panel();
    const someone = visitor();
    const answers = Array.from({ length: 70 }, (_, i) => someone.signIn(`many-${i}@example.com`, { password: 'x' }));
    expect(await count(answers)).toEqual({ [wrong]: 50, [tooMany]: 20 });
  });
});

test('an account that does not exist reaches the limit in the same way, with the same answer', async () => {
  const { visitor } = panel();
  const { email } = await account();
  const answers = await Promise.all(
    [email, 'nobody-at-all@example.com'].map(async (typed) => {
      const someone = visitor();
      await fail(someone, typed, 5);
      const response = await someone.signIn(typed);
      const id = response.headers.get('x-request-id') ?? '';
      return `${response.status} ${JSON.stringify([...response.headers])} ${await response.text()}`.replaceAll(id, '');
    }),
  );
  expect(answers[0]).toContain('too_many_requests');
  expect(answers[0]).toBe(answers[1]);
});

test('a right password that lacks the second step is no failure', async () => {
  const { visitor } = panel();
  const { id, email } = await account();
  const device = { userid: Number(id), type: 'totp', body: '{}', created_at: '2026-01-01 00:00:00' };
  await db.insertInto('mfa_devices').values(device).execute();
  const someone = visitor();
  for (let i = 0; i < 7; i++) expect(await problemOf(await someone.signIn(email))).toBe('403 second_step_required');
});

test('Redis holds neither the email address nor the network address, and forgets by itself', async () => {
  const { visitor } = panel();
  const someone = visitor('192.0.2.123');
  await fail(someone, 'who-is-this@example.com', 1);
  const prefix = redis.options.keyPrefix ?? '';
  const keys = (await redis.keys(`${prefix}*`)).map((key) => key.slice(prefix.length));
  expect(keys.length).toBeGreaterThanOrEqual(3);
  const held: string[] = [];
  for (const key of keys) {
    held.push(key, ...(await redis.zrange(key, 0, -1)));
    expect(await redis.pttl(key)).toBeGreaterThan(0);
  }
  expect(held.join('\n')).not.toMatch(/who-is-this|192\.0\.2\.123|2001:db8|@/);
  expect(held.join('\n')).not.toContain(password);
});
