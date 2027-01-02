import { describe, expect, it } from 'vitest';
import { ApiProblem } from '../../../api/problem.ts';
import { notSaidByList, oldestOf, type Asked } from './how-old.ts';

const second = 1000;
const minute = 60 * second;
const now = Date.parse('2026-03-01T09:30:00+08:00');
const failure = (status: number, retryAfter: number | null = null): ApiProblem =>
  new ApiProblem({ title: '', status, code: 'x', errors: [], request_id: null }, retryAfter);
/** The details of a node, which are asked for once a minute. */
const details = (ago: number, given: Partial<Asked> = {}): Asked => ({
  ...{ at: now - ago, isAsking: false, error: null, every: minute },
  ...given,
});
const list = (ago: number, given: Partial<Asked> = {}): Asked => ({
  ...{ at: now - ago, isAsking: false, error: null },
  ...given,
});
const usual = { isLate: false, isSigningIn: false };
const away = { error: failure(0) };

describe('what the sentence about old values is about', () => {
  it('says nothing while every answer comes', () => {
    expect(oldestOf([list(20 * second), details(minute)], now, usual)).toBeUndefined();
  });

  it('is the oldest of those that failed', () => {
    const [all, node] = [list(30 * second, away), details(70 * second, away)];
    expect(oldestOf([all, node], now, usual)).toBe(node);
    // an older one that is as it should be has no part in it
    expect(oldestOf([all, details(70 * second)], now, usual)).toBe(all);
  });

  it('is never hidden by an older one of which there is nothing to say', () => {
    const fault = details(3 * minute, { error: failure(500) });
    const silent = [
      details(9 * minute),
      details(9 * minute, { isAsking: true }),
      details(50 * second, { error: failure(503, 30) }),
    ];
    for (const one of silent) expect(oldestOf([one, fault], now, usual)).toBe(fault);
  });

  it('is one without an error when its answer is missed for a minute, and the next one takes long', () => {
    const late = details(2 * minute + 1, { isAsking: true });
    const isLate = { ...usual, isLate: true };
    expect(oldestOf([list(10 * second), late], now, isLate)).toBe(late);
    expect(oldestOf([late], now, usual)).toBeUndefined();
    expect(oldestOf([details(2 * minute, { isAsking: true })], now, isLate)).toBeUndefined();
    // what is not on its way is not late
    expect(oldestOf([details(9 * minute)], now, isLate)).toBeUndefined();
  });

  it('is an old one while somebody is asked for the password', () => {
    const old = details(9 * minute);
    expect(oldestOf([old], now, { ...usual, isSigningIn: true })).toBe(old);
  });

  it('is a busy one only after a minute', () => {
    const busy = { error: failure(503, 30) };
    expect(oldestOf([details(minute, busy)], now, usual)).toBeUndefined();
    const old = details(minute + 1, busy);
    expect(oldestOf([old], now, usual)).toBe(old);
  });
});

describe('what the list beside it says already', () => {
  it('is not said again', () => {
    const own = [details(80 * second, away), details(3 * minute)];
    expect(notSaidByList(own, list(70 * second, away), now)).toEqual([]);
    // the answer of the list is missed, and the page says so in a moment
    expect(notSaidByList(own, list(61 * second, { isAsking: true }), now)).toEqual([]);
  });

  it('is not all when the node was old before the list was', () => {
    const own = [details(4 * minute, away), details(80 * second, away)];
    expect(notSaidByList(own, list(70 * second, away), now)).toEqual([own[0]]);
  });

  it('is nothing while the list is as it should be, or only busy', () => {
    const own = [details(80 * second, away)];
    expect(notSaidByList(own, list(15 * second), now)).toEqual(own);
    expect(notSaidByList(own, list(15 * second, { error: failure(503, 30) }), now)).toEqual(own);
  });
});
