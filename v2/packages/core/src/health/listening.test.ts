import { expect, test } from 'vitest';
import { listen, type Listening } from './listening.ts';

const now = 1_800_000_000;
const steady: Listening = { roundAt: now - 15, since: now - 9000, nodesSince: now - 5000 };

test('as long as rounds follow each other, it has listened since the first of them', () => {
  expect(listen(steady, { now, newestCheckIn: now - 10 })).toEqual({ ...steady, roundAt: now });
});

test('after a gap it begins to listen anew, because nobody could be heard meanwhile', () => {
  const after = (roundAt: number) => listen({ ...steady, roundAt }, { now, newestCheckIn: now - 400 });
  expect(after(now - 60).since).toBe(steady.since);
  expect(after(now - 61)).toEqual({ roundAt: now, since: now, nodesSince: now });
  // the clock was set back
  expect(after(now + 3600)).toEqual({ roundAt: now, since: now, nodesSince: now });
  expect(after(0)).toEqual({ roundAt: now, since: now, nodesSince: now });
});

test('while no node checks in, nodes are not heard; they are again from the next check-in on', () => {
  expect(listen(steady, { now, newestCheckIn: now - 89 }).nodesSince).toBe(steady.nodesSince);
  const quiet = listen(steady, { now, newestCheckIn: now - 90 });
  expect(quiet).toEqual({ roundAt: now, since: steady.since, nodesSince: 0 });
  expect(listen(quiet, { now: now + 15, newestCheckIn: now - 90 }).nodesSince).toBe(0);
  expect(listen(quiet, { now: now + 15, newestCheckIn: now + 12 }).nodesSince).toBe(now + 15);
});
