import { afterEach, expect, test, vi } from 'vitest';
import { problemOf, Visitor } from '../../testing/visitor.ts';
import { testPanel } from './fixture.ts';

const { redis, start, account, sessionsOf } = await testPanel();
afterEach(() => {
  vi.restoreAllMocks();
});

/** The lines of the log that are about the sign-in and Redis. */
const linesAbout = (logged: string): string[] => logged.split('\n').filter((line) => line.includes('Redis does not'));

test('when Redis fails, or answers with something that is no answer, nobody signs in, and the log says what failed', async () => {
  const { id, email } = await account();
  for (const [name, fail] of [
    ['ReplyError', () => Promise.reject(Object.assign(new Error(`about ${email}`), { name: 'ReplyError' }))],
    ['TypeError', () => Promise.resolve(null)],
    ['TypeError', () => Promise.resolve('0')],
  ] as const) {
    const { app, logged } = start();
    vi.spyOn(redis, 'eval').mockImplementationOnce(fail);
    const response = await new Visitor(app).signIn(email);
    expect([name, response.headers.get('retry-after'), await problemOf(response)]).toEqual([
      name,
      '5',
      '503 unavailable',
    ]);
    const lines = linesAbout(logged());
    expect(lines).toEqual([expect.stringContaining(`"code":"${name}"`)]);
    expect(logged()).not.toContain(email);
  }
  expect(await sessionsOf(id)).toEqual([]);
});

test('when Redis goes away during the check, the answer comes all the same, and the log says that nothing was counted', async () => {
  const { email } = await account();
  for (const [password, answer] of [
    [undefined, '200'],
    ['x', '401 wrong_email_or_password'],
  ] as const) {
    const { app, logged } = start();
    const real = redis.eval.bind(redis);
    // the first question lets the try in, and the second one is to count it
    vi.spyOn(redis, 'eval').mockImplementationOnce(real).mockRejectedValueOnce(new Error('the connection is closed'));
    const response = await new Visitor(app).signIn(email, password === undefined ? {} : { password });
    expect(await problemOf(response)).toBe(answer);
    expect(linesAbout(logged())).toEqual([expect.stringContaining('was not counted')]);
    vi.restoreAllMocks();
  }
});
