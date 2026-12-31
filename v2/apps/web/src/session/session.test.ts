import { describe, expect, it, vi } from 'vitest';
import { failedWith } from '../api/problem.ts';
import { createSession, type AppSession, type SignInSignals } from './session.ts';

const answer = (status: number, body?: unknown, headers: Record<string, string> = {}): Response =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers });
const problem = (status: number, code: string, headers: Record<string, string> = {}): Response =>
  answer(status, { title: code, status, code, request_id: '01J0' }, headers);

interface Person {
  readonly id: number;
  readonly operator?: boolean;
  readonly banned?: boolean;
}

/** One browser: its cookie, which all tabs share, and a server that knows two accounts. */
function openBrowser() {
  let signedIn: { person: Person; token: string } | null = null;
  let tokens = 0;
  let isAway = false;
  const tabs = new Set<{ readonly hear: (message: unknown) => void }>();
  const requests: string[] = [];

  const enter = (person: Person): void => {
    signedIn = { person, token: `token-${++tokens}` };
  };
  const serve = (path: string, init: RequestInit = {}): Response => {
    const { method = 'GET' } = init;
    const token = new Headers(init.headers).get('x-csrf-token');
    requests.push(`${method} ${path.replace('/api/v1', '')} ${token ?? '-'}`);
    if (path.endsWith('/session') && method === 'POST') {
      const body = typeof init.body === 'string' ? init.body : '';
      if (!body.includes('"password":"right"')) return problem(401, 'wrong_email_or_password');
      enter({ id: Number(/customer-(\d+)/.exec(body)?.[1]) });
    }
    if (!signedIn) return method === 'DELETE' ? answer(204) : problem(401, 'not_signed_in');
    if (method !== 'GET' && method !== 'POST' && token !== signedIn.token) return problem(403, 'invalid_csrf_token');
    if (path.endsWith('/session') && method === 'DELETE') {
      signedIn = null;
      return answer(204);
    }
    if (path.endsWith('/session')) {
      const { person } = signedIn;
      const account = {
        id: person.id,
        name: `Customer ${person.id}`,
        email: `customer-${person.id}@example.com`,
        operator: person.operator ?? false,
        banned: person.banned ?? false,
        banned_reason: null,
      };
      return answer(200, { data: { account, ends_at: '2026-01-01T00:00:00Z', csrf_token: signedIn.token } });
    }
    return signedIn.person.banned ? problem(403, 'account_banned') : answer(200, { data: signedIn.person.id });
  };

  const openTab = async () => {
    const loaded: string[] = [];
    let isAtWork = true;
    const own: { hear: (message: unknown) => void } = { hear: () => undefined };
    tabs.add(own);
    const session = createSession({
      fetch: (path, init) =>
        isAway
          ? Promise.reject(new TypeError('failed to fetch'))
          : Promise.resolve(serve(typeof path === 'string' ? path : '', init)),
      channel: {
        tell: (message) => {
          for (const tab of tabs) if (tab !== own) tab.hear(message);
        },
        listen: (hear) => {
          own.hear = hear;
        },
      },
      loadAnew: (where) => loaded.push(where),
      isAtWork: () => isAtWork,
    });
    await session.start();
    return {
      session,
      loaded,
      rests: () => {
        isAtWork = false;
      },
    };
  };
  return {
    openTab,
    enter,
    end: () => {
      signedIn = null;
    },
    goAway: (away: boolean) => {
      isAway = away;
    },
    requests,
  };
}

const signals = (): SignInSignals => ({ gone: new AbortController().signal, stop: new AbortController().signal });
const signIn = (session: AppSession, id: number, password = 'right'): Promise<void> =>
  session.signIn({ email: `customer-${id}@example.com`, password }, signals());
const change = (session: AppSession): Promise<unknown> =>
  session.api.send('PATCH', '/me', (body) => body, { body: { note: 'typed' } });
const settled = (): Promise<void> => new Promise((done) => setTimeout(done, 5));

describe('who is signed in', () => {
  it('is nobody, somebody, or not known, which are three different things', async () => {
    const browser = openBrowser();
    const { session } = await browser.openTab();
    expect(session.state().kind).toBe('nobody');
    browser.goAway(true);
    const lost = await browser.openTab();
    expect(lost.session.state().kind).toBe('failed');
    await expect(lost.session.tryAgain()).rejects.toMatchObject({ code: 'no_connection' });
    browser.goAway(false);
    browser.enter({ id: 1 });
    await lost.session.tryAgain();
    expect(lost.session.state()).toMatchObject({ kind: 'somebody', session: { account: { id: 1 } } });
  });

  it('is not known while an answer is not what was promised', async () => {
    const session = createSession({
      fetch: () => Promise.resolve(answer(200, { data: { account: { id: '1' } } })),
      channel: { tell: () => undefined, listen: () => undefined },
      loadAnew: () => undefined,
      isAtWork: () => true,
    });
    await session.start();
    expect(session.state()).toMatchObject({ kind: 'failed', error: { code: 'unreadable_answer' } });
  });

  it('sends the token with what changes something, from the moment of the sign-in', async () => {
    const browser = openBrowser();
    const { session } = await browser.openTab();
    await signIn(session, 1);
    await change(session);
    expect(browser.requests).toEqual(['GET /session -', 'POST /session -', 'PATCH /me token-1']);
  });
});

describe('a session that ends while a page is open', () => {
  it('asks again and sends once more, with the new token', async () => {
    const browser = openBrowser();
    browser.enter({ id: 1 });
    const { session } = await browser.openTab();
    browser.end();
    const sent = change(session);
    await settled();
    expect(session.request.isOpen()).toBe(true);
    await expect(signIn(session, 1, 'wrong')).rejects.toMatchObject({ code: 'wrong_email_or_password' });
    expect(session.request.isOpen()).toBe(true);
    await signIn(session, 1);
    await expect(sent).resolves.toEqual({ data: 1 });
    expect(session.request.isOpen()).toBe(false);
    expect(browser.requests.at(-1)).toBe('PATCH /me token-2');
  });

  it('stays quiet after the window was closed, until the person does something', async () => {
    const browser = openBrowser();
    browser.enter({ id: 1 });
    const { session, rests } = await browser.openTab();
    browser.end();
    const sent = change(session);
    await settled();
    session.request.answer(false);
    await expect(sent).rejects.toMatchObject({ code: 'not_signed_in' });
    expect(session.state().kind).toBe('somebody');
    rests();
    await expect(session.api.get('/me', (body) => body)).rejects.toMatchObject({ code: 'not_signed_in' });
    expect(session.request.isOpen()).toBe(false);
    const again = change(session);
    await settled();
    expect(session.request.isOpen()).toBe(true);
    session.request.answer(false);
    await again.catch(() => undefined);
  });
});

describe('two tabs of one browser', () => {
  it('leave together when one signs out', async () => {
    const browser = openBrowser();
    browser.enter({ id: 1 });
    const [one, other] = [await browser.openTab(), await browser.openTab()];
    await one.session.signOut();
    for (const { session, loaded } of [one, other]) {
      expect(loaded).toEqual(['start']);
      expect(session.state()).toEqual({ kind: 'asking' });
    }
  });

  it('go on together when one signs in, and the window of the other closes', async () => {
    const browser = openBrowser();
    browser.enter({ id: 1 });
    const [one, other] = [await browser.openTab(), await browser.openTab()];
    browser.end();
    const both = [change(one.session), change(other.session)];
    await settled();
    await signIn(one.session, 1);
    await expect(Promise.all(both)).resolves.toEqual([{ data: 1 }, { data: 1 }]);
    expect(other.session.request.isOpen()).toBe(false);
    expect(other.loaded).toEqual([]);
  });

  it('send a request once more with the new token when it is the same account', async () => {
    const browser = openBrowser();
    browser.enter({ id: 1 });
    const { session, loaded } = await browser.openTab();
    // another tab whose message got lost
    browser.enter({ id: 1 });
    await expect(change(session)).resolves.toEqual({ data: 1 });
    expect(browser.requests.slice(-3)).toEqual(['PATCH /me token-1', 'GET /session -', 'PATCH /me token-2']);
    expect(loaded).toEqual([]);
  });

  it('begin anew when it is another account, and send nothing in its name', async () => {
    const browser = openBrowser();
    browser.enter({ id: 1 });
    const { session, loaded } = await browser.openTab();
    browser.enter({ id: 2 });
    await expect(change(session)).rejects.toMatchObject({ code: 'invalid_csrf_token' });
    expect(loaded).toEqual(['here']);
    expect(session.state().kind).toBe('asking');
    expect(browser.requests.filter((request) => request.startsWith('PATCH'))).toHaveLength(1);
  });
});

describe('signing out', () => {
  it('says that it failed, and nobody looks signed out', async () => {
    const browser = openBrowser();
    browser.enter({ id: 1 });
    const { session, loaded } = await browser.openTab();
    browser.goAway(true);
    const error: unknown = await session.signOut().catch((reason: unknown) => reason);
    expect(failedWith(error, 'no_connection')).toBe(true);
    expect(session.state().kind).toBe('somebody');
    expect(loaded).toEqual([]);
  });

  it('shows nothing when "back" brings the page out of memory afterwards', async () => {
    const browser = openBrowser();
    browser.enter({ id: 1 });
    const { session, loaded } = await browser.openTab();
    browser.end();
    const seen = vi.fn(() => session.state().kind);
    session.subscribe(seen);
    await session.start();
    expect(seen.mock.results.map(({ value }) => value as unknown)).not.toContain('somebody');
    expect(loaded).toEqual(['start']);
  });
});

it('a ban that comes while a page is open is seen at the next request', async () => {
  const browser = openBrowser();
  browser.enter({ id: 1 });
  const { session } = await browser.openTab();
  browser.enter({ id: 1, banned: true });
  await expect(session.api.get('/me', (body) => body)).rejects.toMatchObject({ code: 'account_banned' });
  expect(session.state()).toMatchObject({ session: { account: { banned: true } } });
});
