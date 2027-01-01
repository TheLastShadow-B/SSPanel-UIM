import { fixedClock } from '@panel/core';
import { describe, expect, test } from 'vitest';
import { PasswordQueue, type Sender } from './queue.ts';

const step = 25;
const checkMs = 250;
const second = 1000;

interface Flood {
  /** How many tries the attack has under way at one time, each with a wrong password. */
  readonly width: number;
  /** After how many milliseconds a try that was refused comes again. */
  readonly pause: number;
  /** Where the attack's try with this number comes from. `worker` is the one of those at one time. */
  readonly from: (n: number, worker: number) => Sender;
  /** Where the customer with this number comes from. One comes every half second, with the right password. */
  readonly customer: (n: number) => Sender;
  /** How many wrong passwords a customer types first. */
  readonly slips?: number;
}

const customers = 20;

/**
 * Plays a flood through, in a time that only the test moves: a check takes a quarter of a second, and customers come
 * again when they were told to. Returns how long each of them took until the password was accepted, in milliseconds.
 */
async function play({ width, pause, from, customer, slips = 0 }: Flood): Promise<readonly number[]> {
  const clock = fixedClock(new Date('2027-01-01T00:00:00Z'));
  const queue = new PasswordQueue(clock);
  const start = clock.now().getTime();
  const now = (): number => clock.now().getTime() - start;
  const working: { readonly until: number; readonly end: () => void }[] = [];

  /** One try. `over` hears whether the password was looked at. */
  function attempt(sender: Sender, isRight: boolean, over: (wasChecked: boolean) => void): void {
    const place = queue.enter(sender);
    if (typeof place === 'string') {
      over(false);
      return;
    }
    const check = (): Promise<void> =>
      new Promise((resolve) => {
        working.push({ until: now() + checkMs, end: resolve });
      });
    place.check(check).then(
      () => {
        place.leave(isRight ? 'anything else' : 'wrong password');
        over(true);
      },
      () => {
        place.leave('anything else');
        over(false);
      },
    );
  }

  let tries = 0;
  const attackers = Array.from({ length: width }, () => ({ next: 0 }));
  const people = Array.from({ length: customers }, (_, i) => ({
    came: 100 + i * (second / 2),
    next: 100 + i * (second / 2),
    slips,
    took: Number.POSITIVE_INFINITY,
  }));
  while (now() < 60 * second && people.some(({ took }) => took === Number.POSITIVE_INFINITY)) {
    for (const one of working.filter(({ until }) => until <= now())) {
      working.splice(working.indexOf(one), 1);
      one.end();
    }
    await new Promise<void>((resolve) => void setImmediate(resolve));
    attackers.forEach((attacker, worker) => {
      if (attacker.next > now()) return;
      attacker.next = Number.POSITIVE_INFINITY;
      attempt(from(tries++, worker), false, (wasChecked) => {
        attacker.next = now() + (wasChecked ? 0 : pause);
      });
    });
    people.forEach((person, i) => {
      if (person.next > now()) return;
      person.next = Number.POSITIVE_INFINITY;
      attempt(customer(i), person.slips === 0, (wasChecked) => {
        if (!wasChecked) person.next = now() + 3 * second;
        else if (person.slips > 0) [person.slips, person.next] = [person.slips - 1, now()];
        else person.took = now() - person.came;
      });
    });
    clock.advance(step);
  }
  return people.map(({ took }) => took);
}

const hex = (n: number): string => n.toString(16);
const network = (site: string, n: number): Sender => ({
  name: `${site}:${hex(n)}::/64`,
  isKnown: false,
  isShared: false,
  site: `${site}::/48`,
});
const theirs = '2001:db8:bad';
/** Customers from all over: half of them have an IPv4 address, the others a network of 48 bits of their own. */
const elsewhere = (n: number): Sender =>
  n % 2 === 0 ? { name: `198.51.100.${n}`, isKnown: false, isShared: false } : network(`2001:db8:${hex(0x100 + n)}`, 1);

/** A customer who lives in the attacker's network of 48 bits, in one of 64 bits that the attack does not use. */
const neighbour = (n: number): Sender => network(theirs, 0xf000 + n);

const slowest = (took: readonly number[]): number => Math.max(...took);

/** What somebody can do with one network of 48 bits, which holds 65,536 of those that count as one sender. */
const floods: readonly (readonly [string, Omit<Flood, 'customer'>])[] = [
  [
    '2,000 networks, one try each, that wait',
    { width: 2000, pause: 3000, from: (_, worker) => network(theirs, worker) },
  ],
  ['2,000 networks in turn that wait', { width: 200, pause: 3000, from: (n) => network(theirs, n % 2000) }],
  ['nearly all networks in turn that hammer', { width: 200, pause: step, from: (n) => network(theirs, n % 0xf000) }],
];

describe('a flood from one network of 48 bits', () => {
  test.each(floods)('%s: every new customer gets in within 5 seconds', async (_, flood) => {
    expect(slowest(await play({ ...flood, customer: elsewhere }))).toBeLessThanOrEqual(5 * second);
  });

  test.each(floods)('%s: so does everybody who mistypes once', async (_, flood) => {
    expect(slowest(await play({ ...flood, customer: elsewhere, slips: 1 }))).toBeLessThanOrEqual(5 * second);
  });
});

describe('honest customers in one network of 48 bits, each with a network of 64 bits', () => {
  test('get in at once while nobody attacks, also when they mistype', async () => {
    const quiet = { width: 0, pause: 0, from: neighbour, customer: neighbour };
    expect(slowest(await play(quiet))).toBeLessThanOrEqual(checkMs + step);
    expect(slowest(await play({ ...quiet, slips: 2 }))).toBeLessThanOrEqual(5 * second);
  });

  test('get in when a neighbour attacks from 60 networks: what they do themselves counts for more', async () => {
    const flood = { width: 200, pause: step, from: (n: number) => network(theirs, n % 60) };
    expect(slowest(await play({ ...flood, customer: neighbour }))).toBeLessThanOrEqual(5 * second);
  });
});
