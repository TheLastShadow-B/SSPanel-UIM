import { expect, test } from 'vitest';
import { PasswordQueue, type Place } from './queue.ts';

/** Lets everything that can go on do so. */
const settle = (): Promise<void> => new Promise((resolve) => void setImmediate(resolve));

/** A queue whose checks end when the test says so. */
function lab(room?: ConstructorParameters<typeof PasswordQueue>[0]) {
  const queue = new PasswordQueue(room);
  const running: string[] = [];
  const ends = new Map<string, () => void>();
  const places = new Map<string, Place>();
  const enter = (name: string, { known = false, sender = name } = {}): string => {
    const place = queue.enter(sender, known);
    if (typeof place === 'string') return place;
    places.set(name, place);
    void place.check(async () => {
      running.push(name);
      await new Promise<void>((resolve) => ends.set(name, resolve));
      running.splice(running.indexOf(name), 1);
    });
    return 'in';
  };
  return {
    queue,
    enter,
    running: async () => {
      await settle();
      return [...running].sort();
    },
    /** The check ends, and the try is over. */
    end: async (name: string) => {
      ends.get(name)?.();
      await settle();
      places.get(name)?.leave();
    },
  };
}

test('two checks at a time for everybody, and the next one when its turn comes', async () => {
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
  expect(enter('late')).toBe('in');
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

test('one sender has three tries under way at most, until they are over and not only checked', async () => {
  const { queue, enter, end } = lab();
  for (const name of ['a', 'b', 'c']) expect(enter(name, { sender: 'one' })).toBe('in');
  expect(enter('d', { sender: 'one' })).toBe('under way');
  expect(enter('d', { sender: 'two' })).toBe('in');
  await end('a');
  expect(enter('e', { sender: 'one' })).toBe('in');

  const place = queue.enter('three', true);
  if (typeof place === 'string') throw new Error(place);
  await place.check(() => Promise.resolve());
  for (const name of ['f', 'g']) expect(enter(name, { sender: 'three', known: true })).toBe('in');
  expect(enter('h', { sender: 'three', known: true })).toBe('under way');
  place.leave();
  // leaving twice does not make room twice
  place.leave();
  expect(enter('h', { sender: 'three', known: true })).toBe('in');
  expect(enter('i', { sender: 'three', known: true })).toBe('under way');
});

test('a try that fails, or leaves before its turn, gives its place back', async () => {
  const { queue, enter, running } = lab({ shared: 1 });
  const first = queue.enter('first', false);
  const second = queue.enter('second', false);
  if (typeof first === 'string' || typeof second === 'string') throw new Error('no place');
  enter('third');
  await expect(first.check(() => Promise.reject(new Error('the database went away')))).rejects.toThrow('went away');
  first.leave();
  expect(await running()).toEqual([]);
  // it has the turn, and goes without using it
  second.leave();
  expect(await running()).toEqual(['third']);
});
