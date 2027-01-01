import { expect, it } from 'vitest';
import { ApiProblem } from '../api/problem.ts';
import { componentsZh } from '../wording/shared.zh.ts';
import { problemText } from './problem-text.ts';

const { problems } = componentsZh;
const say = (status: number, code: string, retryAfter: number | null = null): string =>
  problemText(new ApiProblem({ title: 'x', status, code, errors: [], request_id: '01J0' }, retryAfter), componentsZh);

it('goes by the code, not by the status', () => {
  expect(say(401, 'not_signed_in')).toBe(problems.signedOut);
  expect(say(401, 'wrong_email_or_password')).toBe(problems.wrongPassword);
  expect(say(403, 'second_step_required')).toBe(problems.secondStep);
  expect(say(403, 'account_banned')).toBe(problems.banned);
  expect(say(503, 'too_busy')).toBe(problems.tooBusy);
  expect(say(503, 'unavailable')).toBe(problems.unavailable);
});

it('says in minutes how long to wait, never too short', () => {
  expect(say(429, 'too_many_requests', 900)).toBe(problems.tooOften(15));
  expect(say(429, 'too_many_requests', 61)).toBe(problems.tooOften(2));
  expect(say(429, 'too_many_requests', 60)).toBe(problems.tooOften(1));
  expect(say(429, 'too_many_requests', 20)).toBe(problems.tooOften(1));
  expect(say(429, 'too_many_requests', 2)).toBe(problems.tooMany);
});

it('gives the number of the request only where nothing else helps', () => {
  expect(say(500, 'internal_error')).toContain('01J0');
  expect(say(502, 'http_502')).toContain('01J0');
  expect(say(503, 'unavailable')).not.toContain('01J0');
  expect(say(401, 'http_401')).toBe(problems.server);
  expect(problemText(new TypeError('secret'), componentsZh)).toBe(problems.server);
});
