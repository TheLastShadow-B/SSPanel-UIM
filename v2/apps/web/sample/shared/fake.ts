/** Made-up data and a made-up server for the sample pages. Nothing here is real, and nothing leaves the browser. */
import { createClient } from '../../src/api/client.ts';
import type { State } from '../../src/components/state-badge.tsx';
import { createSignInRequest } from '../../src/components/sign-in-request.ts';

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
    late: { state: 'slow', word: '延迟', order: 1 },
    online: { state: 'normal', word: '在线', order: 2 },
  };

export const countryNames: Record<Node['country'], string> = {
  hk: '香港',
  jp: '日本',
  tw: '台湾',
  us: '美国',
  sg: '新加坡',
};

export const wait = (milliseconds: number): Promise<void> => new Promise((done) => setTimeout(done, milliseconds));

const answer = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status });

const problem = (status: number, code: string, errors: readonly object[] = []): Response =>
  answer(status, { type: 'about:blank', title: code, status, code, errors, request_id: '01JEXAMPLE' });

const nameIn = (body: unknown): string => {
  if (typeof body !== 'string') return '';
  const given: unknown = JSON.parse(body);
  return typeof given === 'object' && given !== null && 'name' in given ? String(given.name) : '';
};

let signedIn = true;
export const signInRequest = createSignInRequest();

/** Ends the made-up session: the next request is answered with 401. */
export const endSession = (): void => {
  signedIn = false;
};

export async function signIn(password: string): Promise<void> {
  await wait(300);
  if (password !== 'example') await wrongPassword();
  signedIn = true;
}

const wrongPassword = (): Promise<unknown> =>
  createClient({ fetch: () => Promise.resolve(problem(401, 'wrong_password')) }).get('/session', (body) => body);

/** A server that knows a few addresses, each with one kind of answer. */
export const fakeApi = createClient({
  signInAgain: signInRequest.ask,
  fetch: async (address, init) => {
    await wait(400);
    if (!signedIn) return problem(401, 'signed_out');
    const path = typeof address === 'string' ? address : '';
    if (path.endsWith('/broken')) return problem(500, 'internal_error');
    if (path.endsWith('/offline')) throw new TypeError('failed to fetch');
    if (nameIn(init?.body) === 'HK 02') {
      return problem(422, 'validation_failed', [
        { field: 'name', code: 'taken', message: '已经有叫 HK 02 的节点了。' },
      ]);
    }
    return answer(200, { data: {} });
  },
});

export const anything = (body: unknown): unknown => body;
