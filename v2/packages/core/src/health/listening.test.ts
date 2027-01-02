import { expect, test } from 'vitest';
import { awakeSince, isDeaf, listen, type Listening } from './listening.ts';

const now = 1_800_000_000;
const steady: Listening = { roundAt: now - 15, since: now - 9000, nodesSince: now - 5000, deafSince: 0 };

test('as long as rounds follow each other, it has listened since the first of them', () => {
  expect(listen(steady, { now, checkIns: [now - 10] })).toEqual({ ...steady, roundAt: now });
});

test('after a gap it begins to listen anew, because nobody could be heard meanwhile', () => {
  const after = (roundAt: number) => listen({ ...steady, roundAt }, { now, checkIns: [now - 400] });
  expect(after(now - 60).since).toBe(steady.since);
  const anew = { roundAt: now, since: now, nodesSince: now, deafSince: now };
  expect(after(now - 61)).toEqual(anew);
  // the clock was set back
  expect(after(now + 3600)).toEqual(anew);
  expect(after(0)).toEqual(anew);
});

test('while no node checks in, nodes are not heard; they are again from the next check-in on', () => {
  expect(listen(steady, { now, checkIns: [now - 89] }).nodesSince).toBe(steady.nodesSince);
  const quiet = listen(steady, { now, checkIns: [now - 90] });
  expect(quiet).toEqual({ ...steady, roundAt: now, nodesSince: 0 });
  expect(listen(quiet, { now: now + 15, checkIns: [now - 90] }).nodesSince).toBe(0);
  expect(listen(quiet, { now: now + 15, checkIns: [now + 12] }).nodesSince).toBe(now + 15);
});

test('when it begins anew again and again, it knows since when nobody who falls silent would be noticed', () => {
  let state: Listening = { roundAt: 0, since: 0, nodesSince: 0, deafSince: 0 };
  for (let seconds = 0; seconds <= 300; seconds += 75) state = listen(state, { now: now + seconds, checkIns: [] });
  expect(state).toMatchObject({ since: now + 300, deafSince: now });
  expect(isDeaf(state, now + 299)).toBe(false);
  expect(isDeaf(state, now + 300)).toBe(true);
  // the rounds follow each other again, and after three minutes silence can be judged
  for (let seconds = 315; seconds < 480; seconds += 15) state = listen(state, { now: now + seconds, checkIns: [] });
  expect(state.deafSince).toBe(now);
  expect(listen(state, { now: now + 480, checkIns: [] }).deafSince).toBe(0);
  // the clock was set back
  expect(listen({ ...state, deafSince: now + 4000 }, { now: now + 470, checkIns: [] }).deafSince).toBe(now + 470);
});

test('a watcher speaks since it was first heard after a silence', () => {
  expect(awakeSince(0, { heardAt: now - 5, now })).toBe(now);
  expect(awakeSince(now - 900, { heardAt: now - 179, now })).toBe(now - 900);
  expect(awakeSince(now - 900, { heardAt: now - 180, now })).toBe(0);
  expect(awakeSince(0, { heardAt: 0, now })).toBe(0);
  // the clock was set back
  expect(awakeSince(now + 900, { heardAt: now, now })).toBe(now);
  expect(awakeSince(now - 900, { heardAt: now + 900, now })).toBe(0);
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
