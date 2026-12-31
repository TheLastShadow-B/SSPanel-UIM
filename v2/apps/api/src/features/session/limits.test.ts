import { fixedClock } from '@panel/core';
import { describe, expect, test } from 'vitest';
import { PasswordQueue } from '../../passwords/queue.ts';
import { password, problemOf, Visitor } from '../../testing/visitor.ts';
import { storedPassword } from '../../testing/stored.ts';
import { testPanel } from './fixture.ts';
import { startTry, type Trier } from './limits.ts';

const { db, redis, start, account } = await testPanel();
const minute = 60_000;
const tooMany = '429 too_many_requests';
const wrong = '401 wrong_email_or_password';

/** The panel, with a clock of its own, so that the tests do not move each other's time, and room for many checks. */
function panel() {
  const passwordQueue = new PasswordQueue(fixedClock(new Date(0)), { shared: 8, waiting: 100 });
  const { app, clock, services } = start({ passwordQueue });
  return { clock, services, visitor: (address?: string) => new Visitor(app, address) };
}
type Panel = ReturnType<typeof panel>;

async function fail(visitor: Visitor, email: string, times: number): Promise<void> {
  for (let i = 0; i < times; i++) expect(await problemOf(await visitor.signIn(email, { password: 'x' }))).toBe(wrong);
}

/** What came back, and after how many seconds to come again. */
async function heard(response: Response): Promise<string> {
  const after = response.headers.get('retry-after');
  return `${await problemOf(response)}${after === null ? '' : ` after ${after}`}`;
}

/** How many of these answers there are of each kind. */
async function count(answers: readonly Promise<Response>[]): Promise<Record<string, number>> {
  const kinds = await Promise.all(answers.map(async (one) => heard(await one)));
  return Object.fromEntries([...Map.groupBy(kinds, (kind) => kind)].map(([kind, all]) => [kind, all.length]));
}

/** Tries that go past the line for checks, so that only the limits hold them back. */
async function tryAtOnce({ services }: Panel, triers: readonly Trier[], outcome: 'failure' | 'success') {
  const tries = await Promise.allSettled(triers.map((trier) => startTry(services, trier)));
  const finishes = tries.flatMap((one) => (one.status === 'fulfilled' ? [one.value] : []));
  await Promise.all(finishes.map((finish) => finish(outcome)));
  return finishes.length;
}
const anybody = (email: string, network: string, isNode = false): Trier => ({
  kind: 'anybody',
  email,
  network,
  isNode,
});

describe('one account from one address', () => {
  test('after 5 failures the right password is refused too, and only there', async () => {
    const { visitor } = panel();
    const [{ email }, other] = [await account(), await account()];
    const someone = visitor();
    await fail(someone, email, 5);
    expect(await heard(await someone.signIn(email))).toBe(`${tooMany} after 900`);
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
    expect(await heard(await someone.signIn(email))).toBe(`${tooMany} after 1`);
    clock.advance(1);
    // the first two are over; a refused try did not count
    await fail(someone, email, 2);
    expect(await heard(await someone.signIn(email))).toBe(`${tooMany} after 600`);
    clock.advance(10 * minute);
    expect((await someone.signIn(email)).status).toBe(200);
  });

  test('never means more than 15 minutes, also when the clock was set back', async () => {
    const { visitor, clock } = panel();
    const { email } = await account();
    const someone = visitor();
    await fail(someone, email, 5);
    clock.advance(-60 * minute);
    expect(await heard(await someone.signIn(email))).toBe(`${tooMany} after 900`);
  });

  test('a success forgets its failures, and no others', async () => {
    const { visitor } = panel();
    const { email } = await account();
    const [someone, elsewhere] = [visitor(), visitor()];
    await fail(elsewhere, email, 5);
    for (let round = 0; round < 6; round++) {
      await fail(someone, email, 4);
      expect((await someone.signIn(email)).status).toBe(200);
      // a browser that keeps no cookies is never known
      someone.known = '';
    }
    expect(await problemOf(await elsewhere.signIn(email))).toBe(tooMany);
  });

  test('30 requests at the same moment, again and again, get no more than 5 tries', async () => {
    const { visitor } = panel();
    const { email } = await account();
    const someone = visitor();
    let tries = 0;
    for (let round = 0; round < 4; round++) {
      const answers = await count(Array.from({ length: 30 }, () => someone.signIn(email, { password: 'x' })));
      tries += answers[wrong] ?? 0;
    }
    expect(tries).toBe(5);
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
    expect((await count(answers))[wrong]).toBe(20);
    expect(await problemOf(await visitor().signIn(email))).toBe(tooMany);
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

  test('70 tries at the same moment for 70 accounts get no further than 50', async () => {
    const own = panel();
    const triers = Array.from({ length: 70 }, (_, i) => anybody(`many-${i}@example.com`, '192.0.2.31'));
    expect(await tryAtOnce(own, triers, 'failure')).toBe(50);
    expect(await problemOf(await own.visitor('192.0.2.31').signIn((await account()).email))).toBe(tooMany);
  });

  test('of a node: 500 failures, because many customers share it', async () => {
    const own = panel();
    await db.insertInto('node').values({ ipv4: '192.0.2.32', ipv6: '2001:db8:32::1', password: 'node-32' }).execute();
    const { email } = await account();
    for (const [address, network] of [
      ['192.0.2.32', '192.0.2.32'],
      ['2001:db8:32::1', '2001:db8:32:0::/64'],
    ] as const) {
      const failures = (length: number) =>
        tryAtOnce(
          own,
          Array.from({ length }, (_, i) => anybody(`${network}-${i}@example.com`, network, true)),
          'failure',
        );
      expect(await failures(499)).toBe(499);
      expect([address, (await own.visitor(address).signIn(email)).status]).toEqual([address, 200]);
      expect(await failures(5)).toBe(1);
      expect([address, await problemOf(await own.visitor(address).signIn(email))]).toEqual([address, tooMany]);
    }
  });

  test('of IPv6: a network of 64 bits is one address in every limit', async () => {
    const { visitor } = panel();
    const [one, other] = [await account(), await account()];
    // for one account
    for (let i = 1; i <= 5; i++) await fail(visitor(`2001:db8:64:1:${i}::${i}`), one.email, 1);
    expect(await problemOf(await visitor('2001:db8:64:1:ffff::9').signIn(one.email))).toBe(tooMany);
    expect((await visitor('2001:db8:64:2::1').signIn(one.email)).status).toBe(200);
    // for one address
    for (let i = 1; i <= 45; i++) await fail(visitor(`2001:db8:64:1::${i}`), `v6-${i}@example.com`, 1);
    expect(await problemOf(await visitor('2001:db8:64:1::ffff').signIn(other.email))).toBe(tooMany);
    expect((await visitor('2001:db8:64:2::1').signIn(other.email)).status).toBe(200);
  });
});

describe('successes', () => {
  test('count as well: 30 for one account in 15 minutes, from wherever they come', async () => {
    const { visitor, clock } = panel();
    const [{ email }, other] = [await account(), await account()];
    const [known, unknown] = [visitor(), visitor()];
    for (let i = 0; i < 15; i++) {
      expect([i, (await known.signIn(email)).status]).toEqual([i, 200]);
      expect([i, (await unknown.signIn(email)).status]).toEqual([i, 200]);
      unknown.known = '';
    }
    expect(await heard(await known.signIn(email))).toBe(`${tooMany} after 900`);
    expect(await heard(await visitor().signIn(email))).toBe(`${tooMany} after 900`);
    expect((await known.signIn(other.email)).status).toBe(200);
    clock.advance(15 * minute);
    expect((await visitor().signIn(email)).status).toBe(200);
  });

  test('and so does a right password that lacks the second step, which is no failure', async () => {
    const { visitor } = panel();
    const { id, email } = await account();
    const device = { userid: Number(id), type: 'totp', body: '{}', created_at: '2026-01-01 00:00:00' };
    await db.insertInto('mfa_devices').values(device).execute();
    const someone = visitor();
    for (let i = 0; i < 30; i++) {
      expect([i, await problemOf(await someone.signIn(email))]).toEqual([i, '403 second_step_required']);
    }
    expect(await problemOf(await someone.signIn(email))).toBe(tooMany);
  });
});

describe('a try that is refused only because others are under way', () => {
  test('hears to come again in 2 seconds, and then gets in', async () => {
    const { visitor } = panel();
    // slow enough that the first three are still at it when the others arrive
    const { email } = await account({ pass: await storedPassword(password, 11) });
    const someone = visitor();
    const answers = await count(Array.from({ length: 6 }, () => someone.signIn(email)));
    expect(answers).toEqual({ '200': 3, [`${tooMany} after 2`]: 3 });
    expect((await someone.signIn(email)).status).toBe(200);
  });

  test('the same when it is the limit that leaves no more room for the moment', async () => {
    const own = panel();
    const { email } = await account();
    const someone = own.visitor('192.0.2.33');
    await fail(someone, email, 4);
    const finish = await startTry(own.services, anybody(email, '192.0.2.33'));
    expect(await heard(await someone.signIn(email))).toBe(`${tooMany} after 2`);
    // whether it goes on depends on how that one ends
    await finish('neither');
    expect((await someone.signIn(email)).status).toBe(200);
  });

  test('one that never ended, because the program did, is forgotten after a minute', async () => {
    const own = panel();
    const { email } = await account();
    const someone = own.visitor('192.0.2.34');
    for (let i = 0; i < 5; i++) await startTry(own.services, anybody(email, '192.0.2.34'));
    // Redis lets go of them by itself too, whatever the clock of the panel says
    const prefix = redis.options.keyPrefix ?? '';
    const keys = (await redis.keys(`${prefix}*:under-way`)).map((key) => key.slice(prefix.length));
    expect(keys.length).toBeGreaterThanOrEqual(4);
    for (const key of keys) {
      const left = await redis.pttl(key);
      expect([left > 0, left <= minute]).toEqual([true, true]);
    }
    expect(await heard(await someone.signIn(email))).toBe(`${tooMany} after 2`);
    own.clock.advance(minute);
    expect((await someone.signIn(email)).status).toBe(200);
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

test('Redis holds neither the email address nor the network address, and forgets by itself', async () => {
  const { visitor } = panel();
  const someone = visitor('192.0.2.123');
  await fail(someone, 'who-is-this@example.com', 1);
  await someone.signIn((await account()).email);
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
