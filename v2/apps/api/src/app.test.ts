import { problem } from '@panel/contract';
import { afterEach, beforeEach, expect, test } from 'vitest';
import type { App } from './app.ts';
import { csrfToken } from './access/forgery.ts';
import { features } from './features/index.ts';
import type { Feature } from './routing/feature.ts';
import type { Route } from './routing/route.ts';
import { callers, calls, during, example, rawExample } from './testing/example.ts';
import { baseUrl, testApp, testConfig } from './testing/harness.ts';

const things = '/api/v1/admin/things';
const json = { 'content-type': 'application/json' };
const as = (name: string): Record<string, string> => ({ authorization: `Bearer ${name}` });
const { app } = testApp({ features: [example, rawExample], callers });

beforeEach(() => {
  calls.length = 0;
});
afterEach(() => {
  during.create = () => undefined;
});

/** Sends a request that must fail, and returns what the answer says, checked against its published form. */
async function failure(target: App, path: string, init?: RequestInit) {
  const response = await target.request(path, init);
  expect(response.headers.get('content-type')).toBe('application/problem+json');
  const body = problem.strict().parse(await response.json());
  expect(body.status).toBe(response.status);
  expect(body.request_id).toBe(response.headers.get('x-request-id'));
  expect(body.request_id).toMatch(/^01[0-9A-HJKMNP-TV-Z]{24}$/);
  return { ...body, headers: response.headers };
}
const post = (body: string, headers: Record<string, string> = {}): RequestInit => ({
  method: 'POST',
  body,
  headers: { ...json, ...as('editor'), ...headers },
});

test('an answer has the described body, a request id, and is not to be stored', async () => {
  const response = await app.request(`${things}?sort=name`, { headers: as('reader') });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ data: [{ id: 1, name: 'name' }], meta: { total: 1, next_cursor: null } });
  expect(response.headers.get('content-type')).toBe('application/json');
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(response.headers.get('x-request-id')).toMatch(/^01/);
});

test('an answer without a body and an answer with several cookies', async () => {
  const gone = await app.request(`${things}/7`, { method: 'DELETE', headers: as('editor') });
  expect([gone.status, await gone.text(), calls]).toEqual([204, '', ['delete 7']]);
  const signedIn = await app.request('/api/v1/session', post('{"email":"a@example.com","password":"x"}'));
  expect(signedIn.headers.getSetCookie()).toEqual(['a=1', 'b=2']);
});

test('every answer of the API tells the time of the panel, a failure too, and no raw answer does', async () => {
  const { app: panel, clock } = testApp({ features: [example, rawExample], callers });
  const dateOf = async (path: string, init?: RequestInit): Promise<string> => {
    const { status, headers } = await panel.request(path, init);
    return `${status} ${headers.get('date')}`;
  };
  expect(await dateOf(things, { headers: as('reader') })).toBe('200 Sat, 31 Jan 2026 12:00:00 GMT');
  clock.advance(86_407_900);
  expect(await dateOf(`${things}/7`, { method: 'DELETE', headers: as('editor') })).toBe(
    '204 Sun, 01 Feb 2026 12:00:07 GMT',
  );
  expect(await dateOf(things)).toBe('401 Sun, 01 Feb 2026 12:00:07 GMT');
  expect(await dateOf('/api/v1/nothing')).toBe('404 Sun, 01 Feb 2026 12:00:07 GMT');
  expect(await dateOf(things, { method: 'PUT' })).toBe('405 Sun, 01 Feb 2026 12:00:07 GMT');
  expect(await dateOf('/mod_mu/bytes')).toBe('299 null');
});

test('an address that does not exist', async () => {
  expect(await failure(app, '/api/v1/nothing')).toMatchObject({ status: 404, code: 'not_found', type: 'about:blank' });
  expect(await failure(app, '/')).toMatchObject({ code: 'not_found' });
});

test('a method that an address does not have, with those that it has', async () => {
  const wrong = await failure(app, things, { method: 'DELETE' });
  expect(wrong).toMatchObject({ status: 405, code: 'method_not_allowed' });
  expect(wrong.headers.get('allow')).toBe('GET, HEAD, POST');
  expect((await failure(app, `${things}/7`, { method: 'PUT' })).headers.get('allow')).toBe('DELETE');
  expect((await app.request(things, { method: 'HEAD', headers: as('reader') })).status).toBe(200);
});

test('without a way to know callers, every route that is not public answers 401', async () => {
  const nobody = testApp({ features: [example] }).app;
  for (const route of example.routes ?? []) {
    const init = {
      method: route.method.toUpperCase(),
      headers: { ...json, ...as('operator'), cookie: 'login=operator' },
    };
    const response = await nobody.request(route.path.replace('{id}', '7'), init);
    if (route.access === 'public') expect(response.status).not.toBe(401);
    else expect(response.status).toBe(401);
  }
  const answer = await failure(nobody, things);
  expect(answer).toMatchObject({ code: 'not_signed_in' });
  expect(answer.headers.get('www-authenticate')).toBe('Bearer');
});

test('an unknown key gets 401, also when a good cookie comes with it', async () => {
  const headers = { ...as('unknown'), cookie: 'login=operator' };
  expect(await failure(app, things, { headers })).toMatchObject({ status: 401, code: 'not_signed_in' });
});

test('edit includes read, and read does not include edit', async () => {
  expect((await app.request(things, { headers: as('editor') })).status).toBe(200);
  const refused = await failure(app, things, post('{"name":"x"}', as('reader')));
  expect(refused).toMatchObject({
    status: 403,
    code: 'insufficient_scope',
    required: { module: 'nodes', level: 'edit' },
  });
  expect(refused.headers.get('www-authenticate')).toBe('Bearer error="insufficient_scope", scope="nodes:edit"');
  expect(calls).toEqual([]);
});

test('a customer reaches their own things and no module, an agent the reverse', async () => {
  const mine = await app.request('/api/v1/me/thing', { headers: { cookie: 'login=customer' } });
  expect(await mine.json()).toEqual({ data: { id: 2, name: 'customer:2' } });
  expect(await failure(app, things, { headers: { cookie: 'login=customer' } })).toMatchObject({
    code: 'insufficient_scope',
    required: { module: 'nodes', level: 'read' },
  });
  expect(await failure(app, '/api/v1/me/thing', { headers: as('editor') })).toMatchObject({ code: 'customers_only' });
});

test('every wrong field is named at once', async () => {
  const wrong = await failure(app, things, post('{"limit":70000,"color":"red"}'));
  expect(wrong).toMatchObject({ status: 422, code: 'validation_failed' });
  expect(wrong.errors?.map(({ field, code }) => [field, code])).toEqual([
    ['name', 'required'],
    ['limit', 'too_large'],
    ['color', 'unknown_field'],
  ]);
  expect(wrong.errors?.[1]?.message).toContain('65535');
  const query = await failure(app, `${things}?sort=color`, { headers: as('reader') });
  expect(query.errors).toMatchObject([{ field: 'sort', code: 'not_allowed' }]);
  const path = await failure(app, `${things}/seven`, { method: 'DELETE', headers: as('editor') });
  expect(path.errors).toMatchObject([{ field: 'id', code: 'invalid_type' }]);
});

test('a body that is not JSON, not UTF-8, missing, of another type, or too large', async () => {
  expect(await failure(app, things, post('{"name":'))).toMatchObject({ status: 400, code: 'invalid_json' });
  expect(await failure(app, things, post(''))).toMatchObject({ status: 400, code: 'invalid_json' });
  const bytes = { ...post(''), body: Buffer.from([0x22, 0xff, 0x22]) };
  expect(await failure(app, things, bytes)).toMatchObject({ code: 'invalid_json' });
  const form = post('name=x', { 'content-type': 'application/x-www-form-urlencoded' });
  expect(await failure(app, things, form)).toMatchObject({ status: 415, code: 'unsupported_media_type' });
  const none = { method: 'POST', headers: as('editor') };
  expect(await failure(app, things, none)).toMatchObject({ status: 415 });
  const large = JSON.stringify({ name: 'x'.repeat(300) });
  expect(await failure(app, things, post(large))).toMatchObject({ status: 413, code: 'body_too_large' });
  // in pieces, and without a length that would give it away
  const stream = new ReadableStream({
    pull: (controller) => {
      controller.enqueue(Buffer.from('x'.repeat(50)));
    },
  });
  const pieces = { ...post(''), body: stream, duplex: 'half' } as const;
  expect(await failure(app, things, pieces)).toMatchObject({ status: 413 });
  expect(calls).toEqual([]);
});

test('an unexpected exception gives nothing away', async () => {
  const { app, logged } = testApp({ features: [example], callers });
  during.create = () => {
    throw new TypeError('table nodes has no column speed', { cause: new Error('the reason') });
  };
  const answer = await failure(app, things, post('{"name":"x"}'));
  expect(answer).toMatchObject({ status: 500, code: 'internal_error' });
  expect(JSON.stringify(answer)).not.toMatch(/speed|TypeError|reason/);
  expect(logged()).toContain('table nodes has no column speed');
  expect(logged()).toContain('the reason');
  expect(logged()).toContain(answer.request_id);
});

// A route whose handler breaks its promise, as code does whose types were silenced.
function withAnswer(body: unknown): Feature {
  const [first] = example.routes ?? [];
  if (!first) throw new Error('the example has no route');
  return { name: 'example', routes: [{ ...first, handle: () => ({ status: 200, body }) }] };
}
const good = { id: 1, name: 'n' };
const meta = { total: 1, next_cursor: null };

test('an answer that does not match its description is an error here', async () => {
  for (const [body, place] of [
    [{ data: [{ ...good, secret: 'x' }], meta }, 'body.data.0.secret: not described'],
    [{ data: [{ ...good, id: '1' }], meta }, 'body.data.0.id: invalid_type'],
    [{ data: [{ id: 1 }], meta }, 'body.data.0.name: invalid_type'],
    [{ data: good, meta }, 'body.data: not described'],
  ] as const) {
    const { app, logged } = testApp({ features: [withAnswer(body)], callers });
    expect(await failure(app, things, { headers: as('reader') })).toMatchObject({ status: 500 });
    expect(logged()).toContain(place);
  }
});

test('in production it is logged, and only what is described is sent', async () => {
  const body = { data: [{ ...good, id: '1', passwd: 'hash', owner: { passwd: 'hash' } }], meta, debug: true };
  const config = testConfig({ PANEL_ENV: 'production' });
  const { app, logged } = testApp({ features: [withAnswer(body)], callers, config });
  const response = await app.request(things, { headers: as('reader') });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ data: [{ id: '1', name: 'n' }], meta });
  expect(logged()).toContain('body.data.0.passwd: not described');
  expect(logged()).not.toContain('hash');
});

const send = (headers: Record<string, string>, path = things): Promise<Response> =>
  Promise.resolve(app.request(path, { method: 'POST', body: '{"name":"x"}', headers: { ...json, ...headers } }));
const signedIn = { cookie: 'login=operator', 'x-csrf-token': csrfToken(testConfig().key, 'login one') };

test('a request that another site made the browser send is refused', async () => {
  const from = { origin: baseUrl };
  for (const [headers, status] of [
    [{ 'sec-fetch-site': 'same-origin' }, 201],
    [{ 'sec-fetch-site': 'none' }, 201],
    [{ 'sec-fetch-site': 'cross-site' }, 403],
    [{ 'sec-fetch-site': 'cross-site', ...from }, 403],
    [{ 'sec-fetch-site': 'same-site' }, 403],
    [{ 'sec-fetch-site': 'same-site', ...from }, 201],
    [{ 'sec-fetch-site': 'anything else', ...from }, 403],
    [from, 201],
    [{ origin: 'https://other.example.com' }, 403],
    [{ origin: 'https://panel.example.com.example.org' }, 403],
    [{ origin: 'null' }, 403],
    [{}, 403],
  ] as const) {
    expect([headers, (await send({ ...signedIn, ...headers })).status]).toEqual([headers, status]);
  }
  expect(await failure(app, things, { method: 'POST', headers: signedIn })).toMatchObject({
    code: 'cross_site_request',
  });
  // reading changes nothing
  const reading = await app.request(things, { headers: { ...signedIn, 'sec-fetch-site': 'cross-site' } });
  expect(reading.status).toBe(200);
});

test('the check is in front of every address but the four that no browser page calls', async () => {
  const forged = { cookie: 'anything=1', 'sec-fetch-site': 'cross-site' };
  for (const path of ['/oauth/telegram', '/oauth', '/api/v1/session', '/submarine', '/payment/other', '/nothing']) {
    expect([path, (await send(forged, path)).status]).toEqual([path, 403]);
  }
  for (const path of ['/mod_mu/users', '/sub/token/clash', '/payment/notify/stripe', '/callback/telegram']) {
    expect([path, (await send(forged, path)).status]).toEqual([path, 404]);
  }
});

test('a request with a key is judged by the key alone', async () => {
  const forged = { cookie: 'login=operator', 'sec-fetch-site': 'cross-site' };
  expect((await send({ ...forged, ...as('editor') })).status).toBe(201);
  expect(calls).toEqual(['agent:2 creates x']);
  // a browser can add this one by itself, so it is not a key
  expect((await send({ ...forged, authorization: 'Basic YTpi' })).status).toBe(403);
});

test('a login needs its own token to change something', async () => {
  const own = { cookie: 'login=operator', 'sec-fetch-site': 'same-origin' };
  for (const token of ['', 'x', csrfToken(testConfig().key, 'login two')]) {
    const init = { method: 'POST', body: '{"name":"x"}', headers: { ...json, ...own, 'x-csrf-token': token } };
    expect(await failure(app, things, init)).toMatchObject({ status: 403, code: 'invalid_csrf_token' });
  }
  expect((await send({ ...own, ...signedIn })).status).toBe(201);
});

test('a login that reads needs no token, and is refused with that of another login', async () => {
  const cookie = 'login=operator';
  for (const headers of [{ cookie }, signedIn]) {
    expect((await app.request(things, { headers })).status).toBe(200);
  }
  for (const token of ['', 'x', csrfToken(testConfig().key, 'login two')]) {
    const init = { headers: { cookie, 'x-csrf-token': token } };
    expect([token, await failure(app, things, init)]).toMatchObject([
      token,
      { status: 403, code: 'invalid_csrf_token' },
    ]);
  }
});

test('a route that does not say who may use it is refused, whatever the types were told', () => {
  const [first] = example.routes ?? [];
  if (!first) throw new Error('the example has no route');
  const silenced = (access: unknown): Route => Object.assign({ ...first }, { access });
  for (const access of [undefined, null, 'anyone', {}, { module: 'nodes' }, { level: 'read' }]) {
    expect(() => testApp({ features: [{ name: 'x', routes: [silenced(access)] }] })).toThrow(things);
  }
  for (const access of [
    { module: 'constructor', level: 'read' },
    { module: 'nodes', level: 'admin' },
    { module: 'records', level: 'edit' },
  ]) {
    expect(() => testApp({ features: [{ name: 'x', routes: [silenced(access)] }] })).toThrow(/names no/);
  }
  expect(() => testApp({ features: [{ name: 'x', routes: [first, first] }] })).toThrow('is there twice');
});

test('nothing is served that the registry does not know', () => {
  const { app } = testApp({ features });
  const known = features.flatMap((feature) => [
    ...(feature.routes ?? []).map(({ method, path }) => `${method.toUpperCase()} ${path}`),
    ...(feature.raw ?? []).flatMap(({ prefix, routes }) =>
      routes.map(({ method, path }) => `${method.toUpperCase()} ${prefix}${path}`),
    ),
  ]);
  const served = app.routes.filter(({ method }) => method !== 'ALL').map(({ method, path }) => `${method} ${path}`);
  expect(served.map((name) => name.replaceAll(/:(\w+)/g, '{$1}')).sort()).toEqual(known.sort());
});
