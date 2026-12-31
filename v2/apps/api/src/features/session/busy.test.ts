import { describe, expect, test } from 'vitest';
import { PasswordQueue } from '../../passwords/queue.ts';
import { baseUrl } from '../../testing/harness.ts';
import { password, problemOf, Visitor } from '../../testing/visitor.ts';
import { testPanel } from './fixture.ts';

const { redis, start, account } = await testPanel();
const countKeys = async (): Promise<number> => (await redis.keys(`${redis.options.keyPrefix ?? ''}*`)).length;

/** A panel in which others take every place for a check and in the line, from as many addresses as it needs. */
function crowded() {
  const passwordQueue = new PasswordQueue();
  const { app } = start({ passwordQueue });
  const places = Array.from({ length: 26 }, (_, i) => passwordQueue.enter(`somebody ${i}`, false));
  expect(places.filter((place) => typeof place === 'string')).toEqual([]);
  return {
    visitor: () => new Visitor(app),
    goAway: () => {
      for (const place of places) if (typeof place !== 'string') place.leave();
    },
  };
}

describe('while too many sign in', () => {
  test('one more is refused at once with 503, and nothing is counted', async () => {
    const { visitor, goAway } = crowded();
    const { email } = await account();
    const before = await countKeys();
    const someone = visitor();
    for (let i = 0; i < 7; i++) {
      const refused = await someone.signIn(email, { password: 'x' });
      expect([await problemOf(refused), refused.headers.get('retry-after')]).toEqual(['503 too_busy', '3']);
    }
    expect(await countKeys()).toBe(before);
    goAway();
    expect((await someone.signIn(email)).status).toBe(200);
  });

  test('refusing one asks neither the database nor Redis', async () => {
    const passwordQueue = new PasswordQueue({ shared: 0 });
    // neither of them answers here
    const { app } = start({ passwordQueue, database: {} }, 'without Redis');
    expect(await problemOf(await new Visitor(app).signIn('nobody@example.com'))).toBe('503 too_busy');
  });

  test('a browser that is known to the account does not wait for them', async () => {
    const { email } = await account();
    const owner = new Visitor(start().app);
    await owner.signIn(email);
    const { visitor } = crowded();
    const here = visitor();
    here.known = owner.known;
    expect((await here.signIn(email)).status).toBe(200);
    // for an account that it never signed in to it is like any other
    expect(await problemOf(await here.signIn((await account()).email))).toBe('503 too_busy');
  });
});

describe('a body', () => {
  test('of more than 8 KB is refused before it is read', async () => {
    const { app, services } = start();
    const headers = { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', origin: baseUrl };
    let pieces = 0;
    const endless = () =>
      new ReadableStream(
        {
          pull: (controller) => {
            pieces++;
            controller.enqueue(Buffer.alloc(1024, 'x'));
          },
        },
        { highWaterMark: 0 },
      );
    const send = (more: Record<string, string>) =>
      app.request('/api/v1/session', {
        method: 'POST',
        headers: { ...headers, ...more },
        body: endless(),
        duplex: 'half',
      });
    expect(await problemOf(await send({ 'content-length': String(8 * 1024 + 1) }))).toBe('413 body_too_large');
    expect(pieces).toBe(0);
    // without a length it is read as far as it may be long, and not further
    expect(await problemOf(await send({}))).toBe('413 body_too_large');
    expect(pieces).toBeLessThanOrEqual(10);
    expect(services.config.environment).toBe('test');
  });

  test('of nearly 8 KB is not', async () => {
    const { email } = await account();
    const response = await new Visitor(start().app).signIn(email, { password: password.padEnd(8000, 'x') });
    expect(response.status).toBe(401);
  });
});
