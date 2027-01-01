import { fixedClock } from '@panel/core';
import { describe, expect, test, vi } from 'vitest';
import { OutOfLine, PasswordQueue, type Place, type Room } from './queue.ts';

/** Lets everything that can go on do so. */
const settle = (): Promise<void> => new Promise((resolve) => void setImmediate(resolve));
const minute = 60_000;

/** A queue whose checks end when the test says so. A try is named after its sender unless the test says otherwise. */
function lab(room: Partial<Room> = {}) {
  const clock = fixedClock(new Date('2027-01-01T00:00:00Z'));
  const queue = new PasswordQueue(clock, room);
  const running: string[] = [];
  const out: string[] = [];
  const ends = new Map<string, () => void>();
  const places = new Map<string, Place>();
  const enter = (
    name: string,
    {
      known = false,
      shared = false,
      sender = name,
      site,
      gone,
    }: { known?: boolean; shared?: boolean; sender?: string; site?: string; gone?: AbortSignal } = {},
  ): string => {
    const place = queue.enter({ name: sender, isKnown: known, isShared: shared, site }, gone && (() => gone));
    if (typeof place === 'string') return place;
    places.set(name, place);
    place
      .check(async () => {
        running.push(name);
        await new Promise<void>((resolve) => ends.set(name, resolve));
        running.splice(running.indexOf(name), 1);
      })
      .catch((error: unknown) => {
        out.push(error instanceof OutOfLine ? name : String(error));
        place.leave('anything else');
      });
    return 'in';
  };
  const end = async (name: string, result: Parameters<Place['leave']>[0] = 'anything else'): Promise<void> => {
    await settle();
    ends.get(name)?.();
    await settle();
    places.get(name)?.leave(result);
  };
  return {
    clock,
    queue,
    enter,
    running: async () => {
      await settle();
      return [...running].sort();
    },
    /** Those that lost their place while they waited. */
    out: async () => {
      await settle();
      return [...out];
    },
    /** The check ends, and the try is over. */
    end,
    /** So many wrong passwords of this sender, one after the other, while nobody else is there. */
    fail: async (sender: string, times: number, more: { known?: boolean; shared?: boolean; site?: string } = {}) => {
      for (let i = 0; i < times; i++) {
        expect(enter(`${sender} fails`, { ...more, sender })).toBe('in');
        await settle();
        await end(`${sender} fails`, 'wrong password');
      }
    },
  };
}

test('two checks at a time for everybody, and among equals the one that came first is next', async () => {
  const { enter, running, end } = lab();
  for (const name of ['a', 'b', 'c', 'd']) expect(enter(name)).toBe('in');
  expect(await running()).toEqual(['a', 'b']);
  await end('b');
  expect(await running()).toEqual(['a', 'c']);
  await end('a');
  expect(await running()).toEqual(['c', 'd']);
});

test('the line has an end, and says so at once', async () => {
  const { enter, running, end } = lab();
  // two are at work and 24 wait
  for (let i = 0; i < 26; i++) expect([i, enter(`other-${i}`)]).toEqual([i, 'in']);
  expect(enter('late')).toBe('full');
  // known browsers have a place and a line of their own
  for (let i = 0; i < 13; i++) expect([i, enter(`known-${i}`, { known: true })]).toEqual([i, 'in']);
  expect(enter('known late', { known: true })).toBe('full');
  expect(await running()).toEqual(['known-0', 'other-0', 'other-1']);
  await end('known-0');
  expect(await running()).toEqual(['known-1', 'other-0', 'other-1']);
  await end('other-0');
  expect(await running()).toEqual(['known-1', 'other-1', 'other-2']);
  expect(enter('later')).toBe('in');
});

test('known browsers take the places of others only while nobody else waits', async () => {
  const { enter, running, end } = lab();
  for (const name of ['k1', 'k2', 'k3', 'k4']) enter(name, { known: true });
  expect(await running()).toEqual(['k1', 'k2', 'k3']);
  enter('other');
  await end('k2');
  expect(await running()).toEqual(['k1', 'k3', 'other']);
  await end('k1');
  expect(await running()).toEqual(['k3', 'k4', 'other']);
});

describe('who goes first', () => {
  // without the turns that are not for the best
  const longestEvery = Number.POSITIVE_INFINITY;

  test.each([false, true])(
    'the one with fewer wrong passwords, whenever it came (known browsers: %j)',
    async (known) => {
      const { enter, running, end, fail } = lab({ shared: known ? 0 : 1, longestEvery });
      await fail('three', 3, { known });
      await fail('one', 1, { known });
      for (const name of ['busy', 'three', 'one', 'none', 'none too']) expect(enter(name, { known })).toBe('in');
      const order: string[] = [];
      for (let i = 0; i < 5; i++) {
        const [name = ''] = await running();
        order.push(name);
        await end(name);
      }
      expect(order).toEqual(['busy', 'none', 'none too', 'one', 'three']);
    },
  );

  test('of the address that many customers share a tenth is held against it', async () => {
    const { enter, running, end, fail } = lab({ shared: 1, longestEvery });
    await fail('node', 15, { shared: true });
    await fail('two', 2);
    await fail('one', 1);
    enter('busy');
    enter('two');
    enter('node', { shared: true });
    enter('one');
    const order: string[] = [];
    for (let i = 0; i < 4; i++) {
      const [name = ''] = await running();
      order.push(name);
      await end(name);
    }
    expect(order).toEqual(['busy', 'one', 'node', 'two']);
  });

  test('of what others in the same site did a tenth is held against it, and all of what it did itself', async () => {
    const { enter, running, end, fail } = lab({ shared: 1, longestEvery });
    const site = 'a site';
    for (let i = 0; i < 4; i++) await fail(`neighbour ${i}`, 3, { site });
    await fail('one', 1);
    await fail('two', 2);
    await fail('one in the site', 1, { site });
    enter('busy');
    enter('one in the site', { site });
    enter('two');
    enter('new in the site', { site });
    enter('one');
    enter('new');
    const order: string[] = [];
    for (let i = 0; i < 6; i++) {
      const [name = ''] = await running();
      order.push(name);
      await end(name);
    }
    // 0, 1, 13 / 10, 2, and 1 + 12 / 10
    expect(order).toEqual(['busy', 'new', 'one', 'new in the site', 'two', 'one in the site']);
  });

  test('a sender that is alone in its site is held to account like one without', async () => {
    const { enter, running, end, fail } = lab({ shared: 1, longestEvery });
    await fail('alone', 1, { site: 'its own' });
    await fail('without', 1);
    enter('busy');
    enter('alone', { site: 'its own' });
    enter('without');
    await end('busy');
    expect(await running()).toEqual(['alone']);
  });

  test('what is held against a sender is forgotten after 15 minutes', async () => {
    const { enter, running, end, fail, clock } = lab({ shared: 1, longestEvery });
    await fail('was bad', 9);
    clock.advance(10 * minute);
    await fail('is bad', 1);
    clock.advance(5 * minute);
    for (const name of ['busy', 'is bad', 'was bad']) enter(name);
    await end('busy');
    expect(await running()).toEqual(['was bad']);
  });

  test('and not any sooner', async () => {
    const { enter, running, end, fail, clock } = lab({ shared: 1, longestEvery });
    await fail('was bad', 1);
    clock.advance(15 * minute - 1);
    for (const name of ['busy', 'was bad', 'new']) enter(name);
    await end('busy');
    expect(await running()).toEqual(['new']);
  });

  test('every fourth turn is for the one that has waited longest, so nobody waits for ever', async () => {
    const { enter, running, end, fail } = lab({ shared: 1, waiting: 24 });
    await fail('patient', 5);
    enter('busy');
    enter('patient');
    // somebody better is always there
    const order: string[] = [];
    for (let i = 0; i < 6; i++) {
      enter(`better ${i}`);
      const [name = ''] = await running();
      order.push(name);
      await end(name);
    }
    // the five failures and the first two here were turns as well, so the next one is the eighth
    expect(order).toEqual(['busy', 'better 0', 'patient', 'better 1', 'better 2', 'better 3']);
  });
});

describe('when the line is full', () => {
  /** One is at work and two wait, each with this many wrong passwords. */
  async function full(first: number, second: number, newcomer: number) {
    const it = lab({ shared: 1, waiting: 2, longestEvery: Number.POSITIVE_INFINITY });
    await it.fail('first', first);
    await it.fail('second', second);
    await it.fail('newcomer', newcomer);
    for (const name of ['busy', 'first', 'second']) expect(it.enter(name)).toBe('in');
    return it;
  }

  test('a better one takes the place of the worst, who hears it at once', async () => {
    for (const [first, second, loser] of [
      [3, 1, 'first'],
      [1, 3, 'second'],
      // among equals the one that came last
      [2, 2, 'second'],
    ] as const) {
      const { enter, out, running, end } = await full(first, second, 0);
      expect(enter('newcomer')).toBe('in');
      expect(await out()).toEqual([loser]);
      await end('busy');
      expect(await running()).toEqual(['newcomer']);
    }
  });

  test('one that is no better is refused, and takes nobody’s place', async () => {
    for (const newcomer of [2, 5]) {
      const { enter, out } = await full(1, 2, newcomer);
      expect(enter('newcomer')).toBe('full');
      expect(await out()).toEqual([]);
    }
  });

  test('among those that did nothing wrong, one that was never refused is better than one that was', async () => {
    const { enter, clock, out, end, running } = lab({ shared: 1, waiting: 1, longestEvery: Number.POSITIVE_INFINITY });
    expect([enter('busy'), enter('early'), enter('attack')]).toEqual(['in', 'in', 'full']);
    clock.advance(3000);
    await end('busy');
    expect(await running()).toEqual(['early']);
    // it did what it was told, and waits; then somebody comes for the first time
    expect(enter('attack')).toBe('in');
    expect(enter('customer')).toBe('in');
    expect(await out()).toEqual(['attack']);
    // but a single wrong password is worse than many refusals
    const other = lab({ shared: 1, waiting: 1, longestEvery: Number.POSITIVE_INFINITY });
    await other.fail('failed once', 1);
    for (const name of ['busy', 'failed once']) expect(other.enter(name)).toBe('in');
    expect(other.enter('refused')).toBe('in');
    expect(await other.out()).toEqual(['failed once']);
  });

  test('a check that has begun is never stopped', async () => {
    const { enter, fail, running, out } = lab({ shared: 1, waiting: 1 });
    await fail('bad', 9);
    enter('bad');
    expect(await running()).toEqual(['bad']);
    expect([enter('good'), enter('good too')]).toEqual(['in', 'full']);
    expect([await running(), await out()]).toEqual([['bad'], []]);
  });

  test('coming again sooner than told is held against a sender, and waiting politely is not', async () => {
    const { enter, clock, out } = await full(0, 0, 0);
    expect(enter('newcomer')).toBe('full');
    clock.advance(3000);
    expect(enter('newcomer')).toBe('full');
    // the others have been here all the time and did nothing wrong, so nobody is better yet
    clock.advance(1000);
    expect(enter('first', { sender: 'first' })).toBe('full');
    expect(enter('first', { sender: 'first' })).toBe('full');
    expect(await out()).toEqual([]);
    clock.advance(2000);
    expect(enter('newcomer')).toBe('in');
    expect(await out()).toEqual(['first']);
  });
});

test('one sender has three tries under way at most, until they are over and not only checked', async () => {
  const { queue, enter, end } = lab();
  for (const name of ['a', 'b', 'c']) expect(enter(name, { sender: 'one' })).toBe('in');
  expect(enter('d', { sender: 'one' })).toBe('under way');
  expect(enter('d', { sender: 'two' })).toBe('in');
  await end('a');
  expect(enter('e', { sender: 'one' })).toBe('in');

  const place = queue.enter({ name: 'three', isKnown: true, isShared: false });
  if (typeof place === 'string') throw new Error(place);
  await place.check(() => Promise.resolve());
  for (const name of ['f', 'g']) expect(enter(name, { sender: 'three', known: true })).toBe('in');
  expect(enter('h', { sender: 'three', known: true })).toBe('under way');
  place.leave('anything else');
  // leaving twice does not make room twice
  place.leave('anything else');
  expect(enter('h', { sender: 'three', known: true })).toBe('in');
  expect(enter('i', { sender: 'three', known: true })).toBe('under way');
});

test('a sender that many customers share has ten', () => {
  const { enter } = lab();
  const answers = Array.from({ length: 12 }, (_, i) => enter(`try ${i}`, { sender: 'node', shared: true }));
  expect(answers.filter((one) => one === 'in')).toHaveLength(10);
  expect(answers.at(-1)).toBe('under way');
});

test('a try that fails, or leaves before its turn, gives its place back', async () => {
  const { queue, enter, running } = lab({ shared: 1 });
  const sender = (name: string) => ({ name, isKnown: false, isShared: false });
  const [first, second] = [queue.enter(sender('first')), queue.enter(sender('second'))];
  if (typeof first === 'string' || typeof second === 'string') throw new Error('no place');
  enter('third');
  await expect(first.check(() => Promise.reject(new Error('the database went away')))).rejects.toThrow('went away');
  first.leave('anything else');
  expect(await running()).toEqual([]);
  // it has the turn, and goes without using it
  second.leave('anything else');
  expect(await running()).toEqual(['third']);
});

test('the next one begins when a check is over, also while that try still goes on, and only one does', async () => {
  const { queue, enter, running } = lab({ shared: 1 });
  const first = queue.enter({ name: 'first', isKnown: false, isShared: false });
  if (typeof first === 'string') throw new Error(first);
  enter('second');
  enter('third');
  await first.check(() => Promise.resolve());
  expect(await running()).toEqual(['second']);
  first.leave('anything else');
  expect(await running()).toEqual(['second']);
});

describe('a place in the line that was lost to a better one', () => {
  test('is free for nobody else: the line is as long as before', async () => {
    const { enter, fail, out } = lab({ shared: 1, waiting: 1, longestEvery: Number.POSITIVE_INFINITY });
    await fail('bad', 3);
    // all at the same moment, before the one that loses its place can do anything
    const answers = ['busy', 'bad', 'good', 'good too'].map((name) => enter(name));
    expect(answers).toEqual(['in', 'in', 'in', 'full']);
    expect(await out()).toEqual(['bad']);
  });

  test('is no failure of the program when its try has not asked for its turn yet, and it hears it then', async () => {
    const { queue, enter, fail } = lab({ shared: 1, waiting: 1, longestEvery: Number.POSITIVE_INFINITY });
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      await fail('bad', 3);
      enter('busy');
      const bad = queue.enter({ name: 'bad', isKnown: false, isShared: false });
      if (typeof bad === 'string') throw new Error(bad);
      expect(enter('good')).toBe('in');
      // Node tells of a failure that nobody hears after everything else
      for (let i = 0; i < 3; i++) await settle();
      expect(unhandled).not.toHaveBeenCalled();
      const work = vi.fn(() => Promise.resolve());
      await expect(bad.check(work)).rejects.toThrow(OutOfLine);
      expect(work).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });
});

describe('what is held against a sender', () => {
  const alone: Partial<Room> = { shared: 1, waiting: 1, longestEvery: Number.POSITIVE_INFINITY };

  /** Whether less is held against a sender than one wrong password: then it gets the place of somebody with one. */
  async function isLittle({ enter, fail, clock }: ReturnType<typeof lab>, sender: string): Promise<boolean> {
    clock.advance(10_000);
    await fail('failed once', 1);
    expect([enter('at work'), enter('waits', { sender: 'failed once' })]).toEqual(['in', 'in']);
    return enter('asks', { sender }) === 'in';
  }

  test.each([
    [0, false],
    [2499, false],
    [2500, true],
    [3000, true],
  ])('after "come again in 3 seconds", coming after %i ms: little is %j', async (ms, little) => {
    const it = lab(alone);
    expect([it.enter('busy'), it.enter('early'), it.enter('late')]).toEqual(['in', 'in', 'full']);
    it.clock.advance(ms);
    expect(it.enter('late')).toBe('full');
    for (const name of ['busy', 'early']) await it.end(name);
    expect(await isLittle(it, 'late')).toBe(little);
  });

  test.each([
    [0, false],
    [1499, false],
    [1500, true],
    [2000, true],
  ])('after "come again in 2 seconds", coming after %i ms: little is %j', async (ms, little) => {
    const it = lab({ ...alone, shared: 3 });
    for (const name of ['a', 'b', 'c']) expect(it.enter(name, { sender: 'many' })).toBe('in');
    expect(it.enter('d', { sender: 'many' })).toBe('under way');
    it.clock.advance(ms);
    expect(it.enter('d', { sender: 'many' })).toBe('under way');
    for (const name of ['a', 'b', 'c']) await it.end(name);
    // two places are taken for good, so that one is left as in the other tests
    for (const name of ['x', 'y']) it.enter(name);
    await it.fail('failed once', 1);
    it.clock.advance(10_000);
    expect([it.enter('z'), it.enter('w1', { sender: 'failed once' })]).toEqual(['in', 'in']);
    for (const name of ['w2', 'w3']) it.enter(name, { sender: 'failed once' });
    expect(it.enter('asks', { sender: 'many' }) === 'in').toBe(little);
  });

  test.each([
    [0, false],
    [2500, true],
  ])('whoever lost a place and comes again after %i ms: little is %j', async (ms, little) => {
    const it = lab(alone);
    expect([it.enter('busy'), it.enter('early'), it.enter('loser')]).toEqual(['in', 'in', 'full']);
    await it.end('busy');
    it.clock.advance(3000);
    // it has been refused once and nobody else has, so the next one is better
    expect([it.enter('loser'), it.enter('better')]).toEqual(['in', 'in']);
    expect(await it.out()).toEqual(['loser']);
    it.clock.advance(ms);
    expect(it.enter('loser')).toBe('full');
    for (const name of ['early', 'better']) await it.end(name);
    expect(await isLittle(it, 'loser')).toBe(little);
  });

  test.each([
    ['waits', false],
    ['works', true],
  ])('whoever goes away while it %s: little is %j', async (who, little) => {
    const it = lab(alone);
    const page = new AbortController();
    for (const name of ['works', 'waits']) it.enter(name, name === who ? { gone: page.signal } : {});
    expect(await it.running()).toEqual(['works']);
    page.abort();
    expect(await it.out()).toEqual(who === 'waits' ? ['waits'] : []);
    for (const name of ['works', 'waits']) await it.end(name);
    expect(await isLittle(it, who)).toBe(little);
  });

  test('a right password is nothing, however often', async () => {
    const it = lab(alone);
    for (let i = 0; i < 5; i++) {
      it.enter('right');
      await it.end('right');
    }
    expect(await isLittle(it, 'right')).toBe(true);
  });
});

test('the memory holds who did something wrong, and nobody else once they have gone', async () => {
  const clock = fixedClock(new Date('2027-01-01T00:00:00Z'));
  const maps: ReadonlyMap<unknown, unknown>[] = [];
  const Real = Map;
  vi.stubGlobal(
    'Map',
    class<K, V> extends Real<K, V> {
      constructor(entries?: Iterable<readonly [K, V]>) {
        super(entries);
        maps.push(this);
      }
    },
  );
  const queue = new PasswordQueue(clock);
  vi.unstubAllGlobals();
  const entries = (): number => maps.reduce((sum, { size }) => sum + size, 0);
  const come = async (name: string, result: Parameters<Place['leave']>[0], site?: string): Promise<void> => {
    const sender = { name, isKnown: false, isShared: false, site };
    const places = [queue.enter(sender), queue.enter(sender)];
    expect(entries()).toBeGreaterThan(0);
    for (const place of places) {
      if (typeof place === 'string') throw new Error(place);
      await place.check(() => Promise.resolve());
      place.leave(result);
    }
  };
  for (let i = 0; i < 50; i++) await come(`right ${i}`, 'anything else', `site ${i}`);
  expect(entries()).toBe(0);
  // an IPv4 address has no site, so it is one entry; the other one is two
  await come('192.0.2.1', 'wrong password');
  expect(entries()).toBe(1);
  await come('2001:db8:1:1::/64', 'wrong password', '2001:db8:1::/48');
  expect(entries()).toBe(3);
});

describe('a sender that goes away', () => {
  test('while it waits leaves the line, and that is held against it', async () => {
    const { enter, running, end, out } = lab({ shared: 1, waiting: 2, longestEvery: Number.POSITIVE_INFINITY });
    const [going, here] = [new AbortController(), new AbortController()];
    enter('busy');
    enter('going', { gone: going.signal });
    enter('here', { gone: here.signal });
    expect(enter('late')).toBe('full');
    going.abort();
    expect(await out()).toEqual(['going']);
    // there is room again, and whoever comes and goes is behind
    enter('going again', { sender: 'going' });
    await end('busy');
    expect(await running()).toEqual(['here']);
  });

  test('before it comes gets no place, and during its check changes nothing', async () => {
    const { enter, running, out } = lab({ shared: 1 });
    const during = new AbortController();
    enter('working', { gone: during.signal });
    expect(await running()).toEqual(['working']);
    during.abort();
    enter('gone already', { gone: AbortSignal.abort() });
    expect([await running(), await out()]).toEqual([['working'], ['gone already']]);
  });
});

test('very many senders in one site do not make the program forget the site', async () => {
  const { queue, enter, end, fail, out } = lab({ shared: 1, waiting: 1 });
  const site = 'a site';
  for (let i = 0; i < 20; i++) await fail(`attacker ${i}`, 1, { site });
  for (const name of ['busy', 'waits']) enter(name);
  // each of them is refused, and leaves something to remember
  for (let i = 0; i < 11_000; i++) {
    expect(queue.enter({ name: `refused ${i}`, isKnown: false, isShared: false, site })).toBe('full');
  }
  for (const name of ['busy', 'waits']) await end(name);
  // after them, because a single sender can be forgotten
  await fail('failed once', 1);

  // a tenth of 20 failures of others is worse than one of its own
  enter('busy again');
  expect(enter('new in the site', { site })).toBe('in');
  expect(enter('somebody else', { sender: 'failed once' })).toBe('in');
  expect(await out()).toEqual(['new in the site']);
});

test('it remembers a bounded number of senders, and forgets first the one that it has known longest', async () => {
  const { fail, enter, running, end } = lab({ shared: 1, longestEvery: Number.POSITIVE_INFINITY });
  await fail('oldest', 5);
  await fail('second', 5);
  for (let i = 0; i < 9999; i++) await fail(`filler ${i}`, 1);
  for (const name of ['busy', 'second', 'oldest']) enter(name);
  await end('busy');
  expect(await running()).toEqual(['oldest']);
}, 60_000);

test('a sender whose 15 minutes were over begins anew, also in the order in which senders are forgotten', async () => {
  const { fail, enter, running, end, clock } = lab({ shared: 1, longestEvery: Number.POSITIVE_INFINITY });
  await fail('again', 5);
  clock.advance(15 * minute);
  await fail('in between', 5);
  await fail('again', 5);
  // one more than there is room for: whoever began longest ago is forgotten, and that is not the first one any more
  for (let i = 0; i < 9999; i++) await fail(`filler ${i}`, 1);
  for (const name of ['busy', 'again', 'in between']) enter(name);
  await end('busy');
  expect(await running()).toEqual(['in between']);
}, 60_000);

test('whatever comes, goes, fails and leaves in whatever order, nobody waits while a place is free', async () => {
  const clock = fixedClock(new Date('2027-01-01T00:00:00Z'));
  const queue = new PasswordQueue(clock);
  // the same numbers every time
  let seed = 20_270_101;
  const below = (n: number): number => {
    seed = (seed * 48_271) % 2_147_483_647;
    return seed % n;
  };
  interface Try {
    readonly known: boolean;
    readonly page: AbortController;
    readonly place: Place;
    state: 'waits' | 'works' | 'is out';
    end: () => void;
  }
  const open = new Set<Try>();
  const leave = (one: Try): void => {
    open.delete(one);
    one.place.leave(below(2) === 0 ? 'wrong password' : 'anything else');
  };
  const count = (state: Try['state'], known: boolean): number =>
    [...open].filter((one) => one.state === state && one.known === known).length;

  for (let i = 0; i < 20_000; i++) {
    clock.advance(below(200));
    const one = [...open][below(Math.max(1, open.size))];
    const what = below(10);
    if (what < 6 || !one) {
      const known = below(4) === 0;
      const page = new AbortController();
      const site = below(3) === 0 ? undefined : `site ${below(3)}`;
      const sender = { name: `sender ${String(known)} ${below(60)}`, isKnown: known, isShared: below(5) === 0, site };
      const place = queue.enter(sender, () => page.signal);
      if (typeof place === 'string') continue;
      const entered: Try = { known, page, place, state: 'waits', end: () => undefined };
      open.add(entered);
      // some are refused by a limit before they ask for their turn
      if (below(8) === 0) leave(entered);
      else {
        place
          .check(() => {
            entered.state = 'works';
            return new Promise<void>((end, fail) => {
              const breaks = (): void => {
                fail(new Error('the database went away'));
              };
              entered.end = below(5) === 0 ? breaks : end;
            });
          })
          .catch(() => undefined)
          .finally(() => {
            entered.state = 'is out';
            leave(entered);
          });
      }
    } else if (what < 9) one.end();
    else one.page.abort();
    await settle();
    const [known, others] = [count('works', true), count('works', false)];
    expect(known + others).toBeLessThanOrEqual(3);
    expect(others).toBeLessThanOrEqual(2);
    if (count('waits', false) > 0) expect(known + others).toBeGreaterThanOrEqual(2);
    if (count('waits', true) > 0) expect(known).toBeGreaterThanOrEqual(1);
  }
  // and when nobody new comes, everybody has their turn
  for (let i = 0; i < 100 && open.size > 0; i++) {
    for (const one of open) one.end();
    await settle();
  }
  expect(open.size).toBe(0);
}, 60_000);
