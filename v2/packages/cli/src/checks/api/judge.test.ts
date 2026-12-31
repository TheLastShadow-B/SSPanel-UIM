import { expect, test } from 'vitest';
import { judgeAnswers } from './judge.ts';

const routes = [{ name: 'GET /a', answers: ['200', '204'] }];

test('an answer counts once a test got it and it matched', () => {
  const good = { route: 'GET /a', status: '200', wrong: [] };
  expect(judgeAnswers(routes, [good, good, { ...good, status: '204' }])).toEqual({
    passed: 2,
    total: 2,
    differences: [],
  });
});

test('an answer that no test got, and one that does not match, are reported', () => {
  const tried = [{ route: 'GET /a', status: '200', wrong: ['body.x: not described'] }];
  expect(judgeAnswers(routes, tried)).toEqual({
    passed: 0,
    total: 2,
    differences: ['GET /a answers 200 with body.x: not described', 'GET /a no test gets its answer 204'],
  });
});
