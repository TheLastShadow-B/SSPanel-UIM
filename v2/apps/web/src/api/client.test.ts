import { describe, expect, it, vi } from 'vitest';
import { createClient, type ClientOptions, type Standing } from './client.ts';
import { ApiProblem } from './problem.ts';
import { createServerClock } from './server-clock.ts';

const json = (status: number, body: unknown, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

const problem = (status: number, code: string, more: object = {}): Response =>
  json(status, { type: 'about:blank', title: code, status, code, request_id: '01J0', ...more });

/** A client whose server gives these answers, one after the other. */
function clientWith(answers: readonly (Response | Error)[], options: ClientOptions = {}) {
  const left = [...answers];
  const fetch = vi.fn<(address: unknown, init?: RequestInit) => Promise<Response>>(() => {
    const next = left.shift();
    if (next === undefined) return Promise.reject(new Error('no answer left'));
    return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
  });
  return { client: createClient({ ...options, fetch }), fetch };
}

const readName = (body: unknown): string => {
  if (typeof body === 'object' && body !== null && 'name' in body && typeof body.name === 'string') return body.name;
  throw new TypeError('no name');
};

async function failure(work: Promise<unknown>): Promise<ApiProblem> {
  const error: unknown = await work.then(
    () => null,
    (reason: unknown) => reason,
  );
  if (error instanceof ApiProblem) return error;
  throw new Error('it did not fail with an ApiProblem', { cause: error });
}

describe('the API client', () => {
  it('sends JSON, the token and the key, and reads the answer', async () => {
    const { client, fetch } = clientWith([json(201, { name: 'HK 01' })], { csrfToken: () => 'token' });
    const name = await client.send('POST', '/admin/nodes', readName, {
      body: { name: 'HK 01' },
      idempotencyKey: 'key-1',
      search: { notify: false, group: undefined },
    });
    expect(name).toBe('HK 01');
    const [address, init] = fetch.mock.calls[0] ?? [];
    expect(address).toBe('/api/v1/admin/nodes?notify=false');
    expect(init).toMatchObject({ method: 'POST', credentials: 'same-origin', body: '{"name":"HK 01"}' });
    expect(init?.headers).toMatchObject({ 'Idempotency-Key': 'key-1', 'X-CSRF-Token': 'token' });
  });

  it('gives the reason for each wrong field, and nothing of what the server wrote about it', async () => {
    const errors = [
      { field: 'speed_limit_mbps', code: 'too_large', message: '最大 65535' },
      { field: 'speed_limit_mbps', code: 'other', message: 'second' },
      { field: 7 },
    ];
    const { client } = clientWith([problem(422, 'validation_failed', { errors })]);
    const error = await failure(client.send('PATCH', '/admin/nodes/1', readName, { body: {} }));
    expect(error).toMatchObject({ status: 422, code: 'validation_failed', requestId: '01J0' });
    expect([...error.fields]).toEqual([['speed_limit_mbps', 'too_large']]);
    expect(JSON.stringify(error)).not.toContain('65535');
  });

  it('asks to sign in once for all requests, then sends each again with what was typed', async () => {
    const signInAgain = vi.fn(() => Promise.resolve(true));
    const { client, fetch } = clientWith(
      [
        problem(401, 'not_signed_in'),
        problem(401, 'not_signed_in'),
        json(200, { name: 'a' }),
        json(200, { name: 'b' }),
      ],
      { signInAgain },
    );
    const names = await Promise.all([
      client.send('PATCH', '/me', readName, { body: { name: 'a' } }),
      client.get('/me', readName),
    ]);
    expect(names).toEqual(['a', 'b']);
    expect(signInAgain).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[2]?.[1]?.body).toBe('{"name":"a"}');
  });

  it('gives up on 401 when nobody signs in, and after one repetition', async () => {
    const refused = clientWith([problem(401, 'not_signed_in')], { signInAgain: () => Promise.resolve(false) });
    expect((await failure(refused.client.get('/me', readName))).status).toBe(401);
    expect(refused.fetch).toHaveBeenCalledTimes(1);
    const again = clientWith([problem(401, 'not_signed_in'), problem(401, 'not_signed_in')], {
      signInAgain: () => Promise.resolve(true),
    });
    expect((await failure(again.client.get('/me', readName))).status).toBe(401);
    expect(again.fetch).toHaveBeenCalledTimes(2);
  });

  it("leaves a wrong password and a stranger's 401 to whoever asked", async () => {
    const signInAgain = vi.fn(() => Promise.resolve(true));
    const { client } = clientWith([problem(401, 'wrong_email_or_password'), new Response('<html>', { status: 401 })], {
      signInAgain,
    });
    expect((await failure(client.send('POST', '/session', readName))).code).toBe('wrong_email_or_password');
    expect((await failure(client.get('/me', readName))).code).toBe('http_401');
    expect(signInAgain).not.toHaveBeenCalled();
  });

  it('sends once more, with the new token, when the browser has another session by now', async () => {
    let token = 'old';
    const renewSession = vi.fn(() => {
      token = 'new';
      return Promise.resolve<Standing>('same');
    });
    const { client, fetch } = clientWith([problem(403, 'invalid_csrf_token'), json(200, { name: 'a' })], {
      csrfToken: () => token,
      renewSession,
    });
    expect(await client.send('PATCH', '/me', readName, { body: { name: 'a' } })).toBe('a');
    expect(fetch.mock.calls.map(([, init]) => init?.headers)).toMatchObject([
      { 'X-CSRF-Token': 'old' },
      { 'X-CSRF-Token': 'new' },
    ]);
  });

  it('asks to sign in when nobody is there any more, once for all that were refused for their token', async () => {
    const signInAgain = vi.fn(() => Promise.resolve(true));
    const renewSession = vi.fn(() => Promise.resolve<Standing>('nobody'));
    const refused = problem(403, 'invalid_csrf_token');
    const { client, fetch } = clientWith(
      [refused, refused.clone(), json(200, { name: 'a' }), json(200, { name: 'b' })],
      {
        csrfToken: () => 'old',
        signInAgain,
        renewSession,
      },
    );
    const names = await Promise.all([client.send('PATCH', '/me', readName), client.get('/me', readName)]);
    expect(names).toEqual(['a', 'b']);
    expect([renewSession, signInAgain].map(({ mock }) => mock.calls.length)).toEqual([1, 1]);
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it('sends nothing for a page that shows nobody', async () => {
    const { client, fetch } = clientWith([json(200, { name: 'a' })], { csrfToken: () => null });
    expect((await failure(client.get('/me', readName))).code).toBe('not_signed_in');
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each(['account_banned', 'insufficient_scope'])(
    'looks at the account again after %s, and sends nothing twice',
    async (code) => {
      const renewSession = vi.fn(() => Promise.resolve<Standing>('same'));
      const { client, fetch } = clientWith([problem(403, code)], { renewSession });
      expect((await failure(client.get('/me', readName))).code).toBe(code);
      expect(renewSession).toHaveBeenCalledTimes(1);
      expect(fetch).toHaveBeenCalledTimes(1);
    },
  );

  it('tells a lost connection, an unreadable answer and a page of a proxy apart', async () => {
    const { client } = clientWith([
      new TypeError('failed to fetch'),
      new Response('<html>', { status: 200 }),
      json(200, { nome: 'x' }),
      new Response('<html>Bad gateway</html>', { status: 502 }),
      problem(429, 'too_many_requests', {}),
    ]);
    const codes: string[] = [];
    for (let index = 0; index < 5; index++) codes.push((await failure(client.get('/me', readName))).code);
    expect(codes).toEqual(['no_connection', 'unreadable_answer', 'unreadable_answer', 'http_502', 'too_many_requests']);
  });

  it('passes on an abort as an abort', async () => {
    const stop = new AbortController();
    const { client } = clientWith([new DOMException('stopped', 'AbortError')]);
    stop.abort();
    await expect(client.get('/me', readName, { signal: stop.signal })).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('reads how long to wait', async () => {
    const { client } = clientWith([
      json(429, { code: 'too_many_requests' }, { 'retry-after': '7' }),
      json(429, { code: 'too_many_requests' }, { 'retry-after': 'soon' }),
      json(503, { code: 'unavailable' }, { 'retry-after': '86400000' }),
    ]);
    expect((await failure(client.get('/me', readName))).retryAfterSeconds).toBe(7);
    expect((await failure(client.get('/me', readName))).retryAfterSeconds).toBeNull();
    expect((await failure(client.get('/me', readName))).retryAfterSeconds).toBe(999_999);
  });

  it('hears from every answer what time it is for the panel, from a failure too', async () => {
    const answers = [json(200, { name: 'HK 01' }), problem(503, 'unavailable'), problem(404, 'not_found')];
    const clock = createServerClock();
    const minutesAhead = (): number => Math.round((clock.now() - Date.now()) / 60_000);
    const { client } = clientWith(
      answers.map((answer, place) => {
        answer.headers.set('date', new Date(Date.now() + (place + 1) * 10 * 60_000).toUTCString());
        return answer;
      }),
      { clock },
    );
    await client.get('/me', readName);
    expect(minutesAhead()).toBe(10);
    await failure(client.get('/me', readName));
    expect(minutesAhead()).toBe(20);
    await failure(client.get('/me', readName));
    expect(minutesAhead()).toBe(30);
  });
});
