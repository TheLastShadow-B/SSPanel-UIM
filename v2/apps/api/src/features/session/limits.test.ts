import { fixedClock } from '@panel/core';
import { describe, expect, test } from 'vitest';
import { ProblemError } from '../../errors/problem.ts';
import { PasswordQueue } from '../../passwords/queue.ts';
import { password, problemOf, Visitor } from '../../testing/visitor.ts';
import { storedPassword } from '../../testing/stored.ts';
import { testPanel } from './fixture.ts';
import { startTry, type Outcome, type Trier } from './limits.ts';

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

describe('what was counted', () => {
  /** So many tries one after the other, which all end like this. They have to get in. */
  async function tries({ services }: Panel, trier: Trier, times: number, outcome: Outcome = 'failure'): Promise<void> {
    for (let i = 0; i < times; i++) await (await startTry(services, trier))(outcome);
  }
  /** Whether a try gets in, or after how many seconds it may come again. */
  const ask = async ({ services }: Panel, trier: Trier): Promise<string> => {
    try {
      await (
        await startTry(services, trier)
      )('neither');
      return 'gets in';
    } catch (error) {
      if (!(error instanceof ProblemError)) throw error;
      return `after ${error.details.headers?.['retry-after'] ?? '?'}`;
    }
  };

  test('is not forgotten by a try of which nobody knows how it would have ended', async () => {
    const own = panel();
    const trier = anybody('neither@example.com', '192.0.2.35');
    await tries(own, trier, 4);
    // somebody who closes the page in time must not get rid of their failures
    await tries(own, trier, 3, 'neither');
    await tries(own, trier, 1);
    expect(await ask(own, trier)).toBe('after 900');
  });

  test('from elsewhere, or for others, is not forgotten by a success', async () => {
    const own = panel();
    const email = 'forgets@example.com';
    for (const last of [1, 2, 3]) await tries(own, anybody(email, `198.51.100.${last}`), 5);
    for (let i = 0; i < 45; i++) await tries(own, anybody(`neighbour-${i}@example.com`, '192.0.2.36'), 1);
    await tries(own, anybody(email, '192.0.2.36'), 4);
    await tries(own, anybody(email, '192.0.2.36'), 1, 'success');
    // the account has 15 failures left, and the address 45
    await tries(own, anybody(email, '198.51.100.4'), 5);
    expect(await ask(own, anybody(email, '198.51.100.5'))).toBe('after 900');
    await tries(own, anybody('one-more@example.com', '192.0.2.36'), 5);
    expect(await ask(own, anybody('somebody@example.com', '192.0.2.36'))).toBe('after 900');
  });

  test('longer than 15 minutes ago gives no room to tries at the same moment either', async () => {
    const own = panel();
    const trier = anybody('old@example.com', '192.0.2.37');
    await tries(own, trier, 5);
    own.clock.advance(15 * minute);
    const many = Array.from({ length: 30 }, () => trier);
    expect(await tryAtOnce(own, many, 'failure')).toBe(5);
  });

  test('by several limits keeps somebody waiting for the one that takes longest', async () => {
    const own = panel();
    const trier = anybody('several@example.com', '192.0.2.38');
    for (let i = 0; i < 45; i++) await tries(own, anybody(`several-${i}@example.com`, '192.0.2.38'), 1);
    own.clock.advance(10 * minute);
    await tries(own, trier, 5);
    // the address has room again in 5 minutes, and this account from it in 15
    expect(await ask(own, trier)).toBe('after 900');
    expect(await ask(own, anybody('another@example.com', '192.0.2.38'))).toBe('after 300');
  });

  test('beyond a limit, as when a node was taken away, counts until there is room again', async () => {
    const own = panel();
    const from = (i: number, isNode: boolean) => anybody(`node-${i}@example.com`, '192.0.2.39', isNode);
    for (let i = 0; i < 10; i++) await tries(own, from(i, true), 1);
    own.clock.advance(10 * minute);
    for (let i = 10; i < 60; i++) await tries(own, from(i, true), 1);
    expect(await ask(own, from(99, true))).toBe('gets in');
    // the first ten are over in 5 minutes, and then there are still 50
    expect(await ask(own, from(99, false))).toBe('after 900');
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
    own.clock.advance(minute - 1);
    expect(await heard(await someone.signIn(email))).toBe(`${tooMany} after 2`);
    own.clock.advance(1);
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
