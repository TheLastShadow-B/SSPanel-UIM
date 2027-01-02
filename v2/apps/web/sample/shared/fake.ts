/** Made-up data and a made-up server for the sample pages. Nothing here is real, and nothing leaves the browser. */
import type { State } from '../../src/components/state-badge.tsx';
import { createSession } from '../../src/session/session.ts';

export interface Node {
  readonly id: string;
  readonly name: string;
  readonly country: 'hk' | 'jp' | 'tw' | 'us' | 'sg';
  readonly state: 'offline' | 'late' | 'online';
  readonly telecom: number | null;
  readonly unicom: number | null;
  readonly mobile: number | null;
  readonly users: number;
}

const countries = ['hk', 'jp', 'tw', 'us', 'sg'] as const;

/** Always the same nodes for the same count, so that two pictures of the page can be compared. */
export const makeNodes = (count: number): Node[] =>
  Array.from({ length: count }, (_, index): Node => {
    const country = countries[index % countries.length] ?? 'hk';
    const number = Math.floor(index / countries.length) + 1;
    const state = index === 7 ? 'offline' : index % 11 === 6 ? 'late' : 'online';
    const time = (step: number): number | null => (state === 'offline' ? null : 34 + ((index * step) % 170));
    return {
      id: `${country}-${number}`,
      name: `${country.toUpperCase()} ${String(number).padStart(2, '0')}`,
      country,
      state,
      telecom: time(7),
      unicom: time(13),
      mobile: time(29),
      users: (index * 17) % 43,
    };
  });

export const stateOf: Record<Node['state'], { readonly state: State; readonly word: string; readonly order: number }> =
  {
    offline: { state: 'down', word: '离线', order: 0 },
    late: { state: 'slow', word: '上报中断', order: 1 },
    online: { state: 'normal', word: '正常', order: 2 },
  };

export const countryNames: Record<Node['country'], string> = {
  hk: '香港',
  jp: '日本',
  tw: '台湾',
  us: '美国',
  sg: '新加坡',
};

export const wait = (milliseconds: number): Promise<void> => new Promise((done) => setTimeout(done, milliseconds));

export const answer = (status: number, body: unknown, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), { status, headers });

export const problem = (
  status: number,
  code: string,
  errors: readonly object[] = [],
  headers: Record<string, string> = {},
): Response =>
  answer(status, { type: 'about:blank', title: code, status, code, errors, request_id: '01JEXAMPLE' }, headers);

const nameIn = (body: unknown): string => {
  if (typeof body !== 'string') return '';
  const given: unknown = JSON.parse(body);
  return typeof given === 'object' && given !== null && 'name' in given ? String(given.name) : '';
};

/** Who is there when a page opens, by `?session=` in its address: a customer unless it says otherwise. */
type Visitor = 'customer' | 'operator' | 'banned' | 'nobody' | 'away';
const visitors: readonly Visitor[] = ['customer', 'operator', 'banned', 'nobody', 'away'];
const asked = new URLSearchParams(window.location.search).get('session');
const visitor =
  visitors.find((known) => known === asked) ?? (import.meta.env.BASE_URL === '/' ? 'customer' : 'operator');

let signedIn = visitor !== 'nobody';

/** Ends the made-up session: the next request is answered with 401. */
export const endSession = (): void => {
  signedIn = false;
};

const session = (): Response =>
  answer(200, {
    data: {
      account: {
        id: 17,
        name: '示例用户',
        email: 'user@example.com',
        operator: visitor === 'operator',
        banned: visitor === 'banned',
        banned_reason: visitor === 'banned' ? '多人共用一个账户。' : null,
      },
      ends_at: '2026-03-01T02:30:00.000Z',
      csrf_token: 'made-up',
    },
  });

/** Signs in with the password "example". Others stand for what else can become of it. */
async function answerSignIn(body: unknown): Promise<Response> {
  await wait(300);
  const password = typeof body === 'string' && /"password":"([^"]*)"/.exec(body)?.[1];
  if (password === 'limited') return problem(429, 'too_many_requests', [], { 'retry-after': '720' });
  if (password === 'line') return problem(503, 'too_busy', [], { 'retry-after': '3' });
  if (password === 'second step') return problem(403, 'second_step_required');
  if (password !== 'example') return problem(401, 'wrong_email_or_password');
  signedIn = true;
  return session();
}

/** What one of the apps answers besides, by the end of the address. */
export const answers = new Map<string, () => Response | Promise<Response>>();

/** A server that knows a few addresses, each with one kind of answer. */
const fakeFetch: typeof fetch = async (address, init) => {
  const path = typeof address === 'string' ? address : '';
  if (visitor === 'away') throw new TypeError('failed to fetch');
  if (path.endsWith('/session')) {
    if (init?.method === 'POST') return answerSignIn(init.body);
    return signedIn ? session() : problem(401, 'not_signed_in');
  }
  const own = [...answers].find(([end]) => path.endsWith(end))?.[1];
  if (own && signedIn) return own();
  await wait(400);
  if (!signedIn) return problem(401, 'not_signed_in');
  if (path.endsWith('/broken')) return problem(500, 'internal_error');
  if (path.endsWith('/offline')) throw new TypeError('failed to fetch');
  if (nameIn(init?.body) === 'HK 02') {
    return problem(422, 'validation_failed', [{ field: 'name', code: 'taken', message: 'never shown' }]);
  }
  return answer(200, { data: {} });
};

export const fakeSession = createSession({
  fetch: fakeFetch,
  channel: { tell: () => undefined, listen: () => undefined },
  loadAnew: () => undefined,
  isAtWork: () => true,
});
export const fakeApi = fakeSession.api;

export const anything = (body: unknown): unknown => body;
