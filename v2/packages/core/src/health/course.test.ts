import { describe, expect, test } from 'vitest';
import { follow, isMuted, isReminderDue, isUnstable, mutedUntil, type Course } from './course.ts';

const now = 1_800_000_000;
const open: Course = { unstable: false, goodNews: null, goodAt: null };
const good = (news: number, at = news, until = news) => ({ state: 'gone', news, at, until }) as const;

describe('the end of a fault', () => {
  test('two good rounds end it, at the time of the first one, and one does not', () => {
    const once = follow(open, good(now, now + 3), now + 10);
    expect(once).toEqual({ goodNews: now, goodAt: now + 3, endedAt: null });
    // the same round, seen once more
    expect(follow({ ...open, ...once }, good(now, now + 3, now + 63), now + 65).endedAt).toBeNull();
    expect(follow({ ...open, ...once }, good(now + 60, now + 3, now + 63), now + 70).endedAt).toBe(now + 3);
  });

  test('a minute has to lie between the first good result and the last one, however late it is', () => {
    const once = { ...open, goodNews: now, goodAt: now + 3 };
    expect(follow(once, good(now + 30, now + 3, now + 33), now + 90).endedAt).toBeNull();
    expect(follow(once, good(now + 60, now + 3, now + 62), now + 90).endedAt).toBeNull();
    expect(follow(once, good(now + 60, now + 3, now + 63), now + 64).endedAt).toBe(now + 3);
  });

  test('a bad round between them begins it anew, and so does one of which nothing is known', () => {
    const once = { ...open, goodNews: now, goodAt: now };
    for (const state of ['present', 'unknown'] as const) {
      expect(follow(once, { state }, now + 60)).toEqual({ goodNews: null, goodAt: null, endedAt: null });
    }
    expect(follow(once, { state: 'waiting' }, now + 60)).toEqual({ goodNews: now, goodAt: now, endedAt: null });
  });

  test('one that comes and goes ends after an hour without a fault', () => {
    const unstable = { unstable: true, goodNews: now, goodAt: now };
    expect(follow(unstable, good(now + 3540), now + 3599).endedAt).toBeNull();
    expect(follow(unstable, good(now + 3600), now + 3600).endedAt).toBe(now);
    expect(follow(unstable, { state: 'present' }, now + 3600)).toMatchObject({ goodAt: null, endedAt: null });
  });

  test('when the clock was set back, the good time begins anew instead of lasting for ever', () => {
    const unstable = { unstable: true, goodNews: now, goodAt: now };
    expect(follow(unstable, good(now - 3600), now - 3590)).toEqual({
      goodNews: now - 3600,
      goodAt: now - 3600,
      endedAt: null,
    });
  });
});

test('the fourth fault within an hour is one that comes and goes', () => {
  const begun = [now - 3599, now - 2000, now - 500];
  expect(isUnstable(begun, now)).toBe(true);
  expect(isUnstable(begun.slice(1), now)).toBe(false);
  expect(isUnstable([now - 3600, ...begun.slice(1)], now)).toBe(false);
  // from before the clock was set back
  expect(isUnstable([now + 3000, ...begun.slice(1)], now)).toBe(false);
});

test('a reminder is due after 30 minutes, and then every 6 hours', () => {
  expect(isReminderDue({ toldAt: now, remindedAt: null }, now + 1799)).toBe(false);
  expect(isReminderDue({ toldAt: now, remindedAt: null }, now + 1800)).toBe(true);
  expect(isReminderDue({ toldAt: now, remindedAt: now + 1800 }, now + 1800 + 21_599)).toBe(false);
  expect(isReminderDue({ toldAt: now, remindedAt: now + 1800 }, now + 1800 + 21_600)).toBe(true);
  expect(isReminderDue({ toldAt: null, remindedAt: null }, now + 99_999)).toBe(false);
});

describe('a mute', () => {
  const mute = { subject: 'node:1', from: now - 60, until: now + 60 };
  const fault = { subject: 'node:1', affected: [1] };

  test('ends by itself', () => {
    expect(isMuted(fault, [mute], now)).toBe(true);
    expect(isMuted(fault, [mute], now + 59)).toBe(true);
    expect(isMuted(fault, [mute], now + 60)).toBe(false);
    expect(isMuted(fault, [mute], now - 61)).toBe(false);
  });

  test('is for one thing, and for a fault whose nodes are all muted', () => {
    expect(isMuted({ subject: 'node:2', affected: [2] }, [mute], now)).toBe(false);
    const entry = { subject: 'entry:192.0.2.1', affected: [1, 2] };
    expect(isMuted(entry, [mute], now)).toBe(false);
    expect(isMuted(entry, [mute, { ...mute, subject: 'node:2' }], now)).toBe(true);
    expect(isMuted(entry, [{ ...mute, subject: 'entry:192.0.2.1' }], now)).toBe(true);
    expect(isMuted({ subject: 'watcher:1', affected: [] }, [mute], now)).toBe(false);
  });

  test('says until when: the last mute of the thing itself, or the first end among those of all its nodes', () => {
    const until = (subject: string, seconds: number) => ({ ...mute, subject, until: now + seconds });
    const entry = { subject: 'entry:192.0.2.1', affected: [1, 2] };
    expect(mutedUntil(fault, [until('node:1', 60), until('node:1', 90)], now)).toBe(now + 90);
    expect(mutedUntil(entry, [until('node:1', 60), until('node:2', 90)], now)).toBe(now + 60);
    expect(mutedUntil(entry, [until('node:1', 60), until('node:2', 90), until(entry.subject, 30)], now)).toBe(now + 60);
    expect(mutedUntil(entry, [until('node:1', 60)], now)).toBeUndefined();
  });
});
