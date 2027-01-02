import { expect, test } from 'vitest';
import { listen, type Listening } from './listening.ts';

const now = 1_800_000_000;
const steady: Listening = { roundAt: now - 15, since: now - 9000, nodesSince: now - 5000 };

test('as long as rounds follow each other, it has listened since the first of them', () => {
  expect(listen(steady, { now, checkIns: [now - 10] })).toEqual({ ...steady, roundAt: now });
});

test('after a gap it begins to listen anew, because nobody could be heard meanwhile', () => {
  const after = (roundAt: number) => listen({ ...steady, roundAt }, { now, checkIns: [now - 400] });
  expect(after(now - 60).since).toBe(steady.since);
  expect(after(now - 61)).toEqual({ roundAt: now, since: now, nodesSince: now });
  // the clock was set back
  expect(after(now + 3600)).toEqual({ roundAt: now, since: now, nodesSince: now });
  expect(after(0)).toEqual({ roundAt: now, since: now, nodesSince: now });
});

test('while no node checks in, nodes are not heard; they are again from the next check-in on', () => {
  expect(listen(steady, { now, checkIns: [now - 89] }).nodesSince).toBe(steady.nodesSince);
  const quiet = listen(steady, { now, checkIns: [now - 90] });
  expect(quiet).toEqual({ roundAt: now, since: steady.since, nodesSince: 0 });
  expect(listen(quiet, { now: now + 15, checkIns: [now - 90] }).nodesSince).toBe(0);
  expect(listen(quiet, { now: now + 15, checkIns: [now + 12] }).nodesSince).toBe(now + 15);
});

test('another worker whose clock is a little ahead does not break the listening', () => {
  const other = listen({ ...steady, roundAt: now + 2 }, { now, checkIns: [now - 10] });
  expect(other).toEqual({ ...steady, roundAt: now });
});

test('a check-in from before the clock was set back hides neither silence nor the check-ins of the others', () => {
  const ahead = now + 3000;
  expect(listen(steady, { now, checkIns: [ahead, now - 20] }).nodesSince).toBe(steady.nodesSince);
  expect(listen(steady, { now, checkIns: [ahead, now - 300] }).nodesSince).toBe(0);
  expect(listen(steady, { now, checkIns: [ahead] }).nodesSince).toBe(0);
});

test('where no node has ever checked in, nobody is missed', () => {
  expect(listen({ ...steady, nodesSince: 0 }, { now, checkIns: [] }).nodesSince).toBe(0);
});
