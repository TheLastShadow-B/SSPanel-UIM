import { fixedClock } from '@panel/core';
import { describe, expect, test } from 'vitest';
import { PasswordQueue, type Room } from '../../passwords/queue.ts';
import { baseUrl } from '../../testing/harness.ts';
import { password, problemOf, Visitor } from '../../testing/visitor.ts';
import { storedPassword } from '../../testing/stored.ts';
import { testPanel } from './fixture.ts';

const { redis, db, start, account, sessionsOf } = await testPanel();
const countKeys = async (): Promise<number> => (await redis.keys(`${redis.options.keyPrefix ?? ''}*`)).length;

const tooBusy = '503 too_busy after 3';
const underWay = '429 too_many_requests after 2';

/** What came back, and after how many seconds to come again. */
async function heard(response: Response): Promise<string> {
  const after = response.headers.get('retry-after');
  return `${await problemOf(response)}${after === null ? '' : ` after ${after}`}`;
}

/** A panel in which others are at work in every place for a check, and as many more wait as the test says. */
function crowded({ waiting = 0, room = {} }: { readonly waiting?: number; readonly room?: Partial<Room> } = {}) {
  const realTime = fixedClock(new Date('2027-01-01T00:00:00Z'));
  const passwordQueue = new PasswordQueue(realTime, room);
  const { app } = start({ passwordQueue });
  const enter = (isKnown: boolean, count: number) =>
    Array.from({ length: count }, (_, i) =>
      passwordQueue.enter({ name: `somebody ${String(isKnown)} ${i}`, isKnown, isShared: false }),
    );
  const [shared, reserved] = [room.shared ?? 2, room.reserved ?? 1];
  const places = [...enter(true, reserved), ...enter(false, shared + waiting)];
  expect(places.filter((place) => typeof place === 'string')).toEqual([]);
  return {
    realTime,
    visitor: (address?: string) => new Visitor(app, address),
    /** All of them have what they came for, and everybody else can go on. */
    goAway: () => {
      for (const place of places) if (typeof place !== 'string') place.leave('anything else');
    },
  };
}

const patience = (ms: number): Promise<undefined> => new Promise((resolve) => void setTimeout(resolve, ms, undefined));

/** These tries wait, all but the first that is refused. Then the others go away, and everybody gets an answer. */
async function allOf(tries: readonly Promise<Response>[], goAway: () => void): Promise<Record<string, number>> {
  // nobody but a try that is refused can have an answer while every place is taken
  await Promise.race([...tries, patience(2000)]);
  goAway();
  const kinds = await Promise.all(tries.map(async (one) => heard(await one)));
  return Object.fromEntries([...Map.groupBy(kinds, (kind) => kind)].map(([kind, all]) => [kind, all.length]));
}

describe('while too many sign in', () => {
  test('a try waits for its turn, and nothing happens before that', async () => {
    const { visitor, goAway } = crowded();
    const { id, email } = await account();
    const answer = visitor().signIn(email).then(heard);
    expect(await Promise.race([answer, patience(1000)])).toBeUndefined();
    expect(await sessionsOf(id)).toEqual([]);
    goAway();
    expect(await answer).toBe('200');
  });

  test('one more is refused at once with 503, and nothing is counted', async () => {
    const { visitor, goAway } = crowded({ waiting: 24 });
    const { email } = await account();
    const before = await countKeys();
    const someone = visitor();
    for (let i = 0; i < 7; i++) expect(await heard(await someone.signIn(email, { password: 'x' }))).toBe(tooBusy);
    expect(await countKeys()).toBe(before);
    goAway();
    expect((await someone.signIn(email)).status).toBe(200);
  });

  test('refusing one asks neither the database nor Redis', async () => {
    const passwordQueue = new PasswordQueue(fixedClock(new Date(0)), { shared: 0 });
    // neither of them answers here
    const { app } = start({ passwordQueue, database: {} }, 'without Redis');
    expect(await heard(await new Visitor(app).signIn('nobody@example.com'))).toBe(tooBusy);
  });

  test('a browser that is known to the account does not wait for them', async () => {
    const { email } = await account();
    const owner = new Visitor(start().app);
    await owner.signIn(email);
    const { visitor } = crowded({ waiting: 24, room: { reserved: 0 } });
    const here = visitor();
    here.known = owner.known;
    // there is no place for known browsers here, so what it hears is that their line is full, and not the other
    expect(await heard(await here.signIn(email))).toBe(tooBusy);
    const roomy = crowded({ waiting: 24 });
    const there = roomy.visitor();
    there.known = owner.known;
    const answer = there.signIn(email).then(heard);
    expect(await Promise.race([answer, patience(300)])).toBeUndefined();
    // for an account that it never signed in to it is like any other
    expect(await heard(await there.signIn((await account()).email))).toBe(tooBusy);
    roomy.goAway();
    expect(await answer).toBe('200');
  });

  test('somebody who never failed takes the place of somebody who did, who hears it at once', async () => {
    const passwordQueue = new PasswordQueue(fixedClock(new Date(0)), { shared: 1, waiting: 1 });
    const { app } = start({ passwordQueue });
    const [bad, good] = [new Visitor(app), new Visitor(app)];
    const [one, other] = [await account(), await account()];
    expect(await heard(await bad.signIn(one.email, { password: 'x' }))).toBe('401 wrong_email_or_password');

    const atWork = passwordQueue.enter({ name: 'at work', isKnown: false, isShared: false });
    if (typeof atWork === 'string') throw new Error(atWork);
    const waits = bad.signIn(one.email).then(heard);
    expect(await Promise.race([waits, patience(300)])).toBeUndefined();
    const better = good.signIn(other.email).then(heard);
    expect(await waits).toBe(tooBusy);
    // and the other way round nobody loses a place
    expect(await heard(await bad.signIn(one.email))).toBe(tooBusy);
    expect(await Promise.race([better, patience(300)])).toBeUndefined();
    atWork.leave('anything else');
    expect(await better).toBe('200');
  });
});

test('only a wrong password is held against somebody, and not a right one, with a second step or without', async () => {
  const passwordQueue = new PasswordQueue(fixedClock(new Date(0)), { shared: 1, waiting: 1 });
  const { app } = start({ passwordQueue });
  const { email } = await account();
  const [right, careful, failed] = [new Visitor(app), new Visitor(app), new Visitor(app)];
  for (let i = 0; i < 3; i++) {
    expect(await heard(await right.signIn(email))).toBe('200');
    // without the cookie it counts as its address
    right.known = '';
  }
  const device = { type: 'totp', body: '{}', created_at: '2026-01-01 00:00:00' };
  const other = await account();
  await db
    .insertInto('mfa_devices')
    .values({ ...device, userid: Number(other.id) })
    .execute();
  for (let i = 0; i < 3; i++) {
    expect(await heard(await careful.signIn(other.email))).toBe('403 second_step_required');
  }
  expect(await heard(await failed.signIn(email, { password: 'x' }))).toBe('401 wrong_email_or_password');

  for (const [who, keepsPlace] of [
    [right, true],
    [careful, true],
    [failed, false],
  ] as const) {
    const atWork = passwordQueue.enter({ name: 'at work', isKnown: false, isShared: false });
    if (typeof atWork === 'string') throw new Error(atWork);
    const waits = who.signIn((await account()).email).then(heard);
    expect(await Promise.race([waits, patience(300)])).toBeUndefined();
    // somebody who did nothing at all is better only than one against whom something is held
    const stranger = new Visitor(app).signIn((await account()).email).then(heard);
    expect(await Promise.race([waits, stranger])).toBe(tooBusy);
    atWork.leave('anything else');
    expect([await waits, await stranger]).toEqual(keepsPlace ? ['200', tooBusy] : [tooBusy, '200']);
  }
});

describe('the network of 48 bits around an IPv6 address', () => {
  /** Somebody at `failed` types a wrong password. Then one place is left to wait in, and `waits` has it. */
  async function lastPlace(failed: string, waits: string) {
    const passwordQueue = new PasswordQueue(fixedClock(new Date(0)), { shared: 1, waiting: 1 });
    const { app } = start({ passwordQueue });
    const { email } = await account();
    const wrong = await new Visitor(app, failed).signIn('nobody@example.com', { password: 'x' });
    expect(await heard(wrong)).toBe('401 wrong_email_or_password');
    const atWork = passwordQueue.enter({ name: 'at work', isKnown: false, isShared: false });
    if (typeof atWork === 'string') throw new Error(atWork);
    const waiting = new Visitor(app, waits).signIn(email).then(heard);
    expect(await Promise.race([waiting, patience(300)])).toBeUndefined();
    // somebody else, from far away
    const newcomer = new Visitor(app, '2001:db8:fa:1::1').signIn((await account()).email).then(heard);
    const first = await Promise.race([waiting, newcomer]);
    expect(first).toBe(tooBusy);
    const lost = await Promise.race([waiting.then(() => 'the one that waited'), newcomer.then(() => 'the newcomer')]);
    atWork.leave('anything else');
    expect([await waiting, await newcomer].sort()).toEqual(['200', tooBusy]);
    return lost;
  }

  test('is held to account in part for each network of 64 bits in it', async () => {
    expect(await lastPlace('2001:db8:80:1::1', '2001:db8:80:2::1')).toBe('the one that waited');
  });

  test('is no wider: the next one is a stranger, and so is the next IPv4 address', async () => {
    expect(await lastPlace('2001:db8:80:1::1', '2001:db8:81:1::1')).toBe('the newcomer');
    expect(await lastPlace('192.0.2.80', '192.0.2.81')).toBe('the newcomer');
  });

  test('does not matter for a node, which is one of ours', async () => {
    await db.insertInto('node').values({ ipv4: '192.0.2.82', ipv6: '2001:db8:82:2::1', password: 'node-82' }).execute();
    expect(await lastPlace('2001:db8:82:1::1', '2001:db8:82:2::1')).toBe('the newcomer');
  });
});

describe('three tries under way', () => {
  test('are the most for one address, whatever accounts they are for', async () => {
    const { visitor, goAway } = crowded();
    const accounts = await Promise.all(Array.from({ length: 4 }, () => account()));
    const tries = accounts.map(({ email }) => visitor('192.0.2.70').signIn(email));
    expect(await allOf(tries, goAway)).toEqual({ '200': 3, [underWay]: 1 });
  });

  test('are the most for one IPv6 network of 64 bits', async () => {
    const { visitor, goAway } = crowded();
    const accounts = await Promise.all(Array.from({ length: 4 }, () => account()));
    const tries = accounts.map(({ email }, i) => visitor(`2001:db8:70:1:${i + 1}::${i + 1}`).signIn(email));
    expect(await allOf(tries, goAway)).toEqual({ '200': 3, [underWay]: 1 });
  });

  test('are the most for all known browsers of one account together', async () => {
    const { email } = await account();
    const [one, other] = [new Visitor(start().app), new Visitor(start().app)];
    for (const browser of [one, other]) expect((await browser.signIn(email)).status).toBe(200);
    const { visitor, goAway } = crowded();
    const tries = [one, other, one, other].map(({ known }) => {
      const browser = visitor();
      browser.known = known;
      return browser.signIn(email);
    });
    expect(await allOf(tries, goAway)).toEqual({ '200': 3, [underWay]: 1 });
  });

  test('of the known browsers of one account are no matter to those of another', async () => {
    const people = await Promise.all(Array.from({ length: 2 }, () => account()));
    const first = start().app;
    const { visitor, goAway } = crowded();
    const tries: Promise<Response>[] = [];
    for (const { email } of people) {
      const browser = new Visitor(first);
      expect((await browser.signIn(email)).status).toBe(200);
      for (let i = 0; i < 3; i++) {
        const here = visitor();
        here.known = browser.known;
        tries.push(here.signIn(email));
      }
    }
    expect(await allOf(tries, goAway)).toEqual({ '200': 6 });
  });

  test('are ten for the address of a node', async () => {
    await db.insertInto('node').values({ ipv4: '192.0.2.71', ipv6: '2001:db8:71::1', password: 'node-71' }).execute();
    for (const address of ['192.0.2.71', '2001:db8:71::1', '::ffff:c000:247']) {
      const { visitor, goAway } = crowded();
      const accounts = await Promise.all(Array.from({ length: 11 }, () => account()));
      const tries = accounts.map(({ email }) => visitor(address).signIn(email));
      expect([address, await allOf(tries, goAway)]).toEqual([address, { '200': 10, [underWay]: 1 }]);
    }
  });
});

describe('somebody who goes away', () => {
  test('while they wait leaves the line, and no session is started', async () => {
    const { visitor, goAway } = crowded({ room: { shared: 1, waiting: 1 } });
    const [going, next] = [visitor(), visitor()];
    const [first, second] = [await account(), await account()];
    const page = new AbortController();
    going.gone = page.signal;
    const answer = going.signIn(first.email);
    await patience(200);
    expect(await heard(await next.signIn(second.email))).toBe(tooBusy);
    page.abort();
    await answer.catch(() => undefined);
    // there is room again, before anybody's check is over
    const waits = visitor().signIn(second.email).then(heard);
    expect(await Promise.race([waits, patience(300)])).toBeUndefined();
    goAway();
    expect(await waits).toBe('200');
    expect(await sessionsOf(first.id)).toEqual([]);
  });

  test('during the check has no session either', async () => {
    const { id, email } = await account({ pass: await storedPassword(password, 12) });
    const someone = new Visitor(start().app);
    const page = new AbortController();
    someone.gone = page.signal;
    const answer = someone.signIn(email);
    await patience(60);
    page.abort();
    await answer.catch(() => undefined);
    // long enough for the check to end
    await patience(1500);
    expect(await sessionsOf(id)).toEqual([]);
  });
});

describe('a body', () => {
  test('of more than 8 KB is refused before it is read', async () => {
    const { app, services } = start();
    const headers = { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', origin: baseUrl };
    let pieces = 0;
    const endless = () =>
      new ReadableStream(
        {
          pull: (controller) => {
            pieces++;
            controller.enqueue(Buffer.alloc(1024, 'x'));
          },
        },
        { highWaterMark: 0 },
      );
    const send = (more: Record<string, string>) =>
      app.request('/api/v1/session', {
        method: 'POST',
        headers: { ...headers, ...more },
        body: endless(),
        duplex: 'half',
      });
    expect(await problemOf(await send({ 'content-length': String(8 * 1024 + 1) }))).toBe('413 body_too_large');
    expect(pieces).toBe(0);
    // without a length it is read as far as it may be long, and not further
    expect(await problemOf(await send({}))).toBe('413 body_too_large');
    expect(pieces).toBeLessThanOrEqual(10);
    expect(services.config.environment).toBe('test');
  });

  test('of nearly 8 KB is not', async () => {
    const { email } = await account();
    const response = await new Visitor(start().app).signIn(email, { password: password.padEnd(8000, 'x') });
    expect(response.status).toBe(401);
  });

  test('of exactly 8 KB is not either, and one of a single byte more is', async () => {
    const { email } = await account();
    const send = (length: number): Promise<Response> => {
      const frame = JSON.stringify({ email, password: '' }).length;
      return new Visitor(start().app).signIn(email, { password: 'x'.repeat(length - frame) });
    };
    expect(await problemOf(await send(8 * 1024))).toBe('401 wrong_email_or_password');
    expect(await problemOf(await send(8 * 1024 + 1))).toBe('413 body_too_large');
  });
});
