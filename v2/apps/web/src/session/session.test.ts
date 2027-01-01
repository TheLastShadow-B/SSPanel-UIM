import { describe, expect, it } from 'vitest';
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

/** One browser: its cookie, which all tabs share, and a server whose answers can be held back. */
function openBrowser() {
  let signedIn: { person: Person; token: string } | null = null;
  let tokens = 0;
  let isAway = false;
  let refusal: { readonly code: string; readonly seconds: number } | null = null;
  const tabs = new Set<{ readonly hear: (message: unknown) => void }>();
  const requests: string[] = [];
  const messages: unknown[] = [];
  let released: Promise<unknown> = Promise.resolve();

  const enter = (person: Person): void => {
    signedIn = { person, token: `token-${++tokens}` };
  };
  const serve = (path: string, init: RequestInit = {}): Response => {
    const { method = 'GET' } = init;
    const token = new Headers(init.headers).get('x-csrf-token');
    requests.push(`${method} ${path.replace('/api/v1', '')} ${token ?? '-'}`);
    if (path.endsWith('/session') && method === 'POST') {
      if (refusal) return problem(429, refusal.code, { 'retry-after': String(refusal.seconds) });
      const body = typeof init.body === 'string' ? init.body : '';
      if (!body.includes('"password":"right"')) return problem(401, 'wrong_email_or_password');
      enter({ id: Number(/customer-(\d+)/.exec(body)?.[1]) });
    }
    if (!signedIn) return method === 'DELETE' ? answer(204) : problem(401, 'not_signed_in');
    const isFree = token === null && (method === 'GET' || path.endsWith('/session'));
    if (!isFree && token !== signedIn.token) return problem(403, 'invalid_csrf_token');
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
      fetch: async (path, init) => {
        if (isAway) throw new TypeError('failed to fetch');
        const wait = released;
        const response = serve(typeof path === 'string' ? path : '', init);
        await wait;
        return response;
      },
      channel: {
        tell: (message) => {
          messages.push(message);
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
    /** The same session goes on, and its account may do something else. */
    grant: (person: Person) => {
      if (signedIn) signedIn = { ...signedIn, person };
    },
    end: () => {
      signedIn = null;
    },
    goAway: (away: boolean) => {
      isAway = away;
    },
    /** From now on nobody gets in, and the server says when to come again. */
    refuse: (code: string, seconds: number) => {
      refusal = { code, seconds };
    },
    /** What the server answers from now on is under way until this is called: to let it arrive, or to lose it. */
    hold: () => {
      const { promise, resolve, reject } = Promise.withResolvers<null>();
      promise.catch(() => undefined);
      released = promise;
      const goOn = (): void => {
        if (released === promise) released = Promise.resolve();
      };
      return {
        arrive: () => {
          goOn();
          resolve(null);
        },
        lose: () => {
          goOn();
          reject(new TypeError('failed to fetch'));
        },
      };
    },
    /** Another tab says this, and nothing else of it is there. */
    say: (message: unknown) => {
      for (const tab of tabs) tab.hear(message);
    },
    requests,
    messages,
  };
}

const signals = (): SignInSignals => ({ gone: new AbortController().signal, stop: new AbortController().signal });
const signIn = (session: AppSession, id: number, password = 'right'): Promise<void> =>
  session.signIn({ email: `customer-${id}@example.com`, password }, signals());
const change = (session: AppSession): Promise<unknown> =>
  session.api.send('PATCH', '/me', (body) => body, { body: { note: 'typed' } });
const look = (session: AppSession): Promise<unknown> => session.api.get('/me', (body) => body);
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

  it('sends the token with everything from the moment of the sign-in, and nothing before', async () => {
    const browser = openBrowser();
    const { session } = await browser.openTab();
    await expect(look(session)).rejects.toMatchObject({ code: 'not_signed_in' });
    await signIn(session, 1);
    await change(session);
    await look(session);
    expect(browser.requests).toEqual(['GET /session -', 'POST /session -', 'PATCH /me token-1', 'GET /me token-1']);
  });

  it('is told to the other tabs without saying who', async () => {
    const browser = openBrowser();
    const { session } = await browser.openTab();
    await signIn(session, 1, 'wrong').catch(() => undefined);
    expect(browser.messages).toEqual([]);
    await signIn(session, 1);
    await session.signOut();
    expect(browser.messages).toEqual(['signed in', 'signed out']);
  });

  it('is said once to the page that opens after the sign-in, and never after a reload', async () => {
    const browser = openBrowser();
    const { session } = await browser.openTab();
    expect(session.hasComeIn()).toBe(false);
    await signIn(session, 1);
    expect([session.hasComeIn(), session.hasComeIn()]).toEqual([true, false]);
    const other = await browser.openTab();
    expect(other.session.hasComeIn()).toBe(false);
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
    await expect(look(session)).rejects.toMatchObject({ code: 'not_signed_in' });
    expect(session.request.isOpen()).toBe(false);
    const again = change(session);
    await settled();
    expect(session.request.isOpen()).toBe(true);
    session.request.answer(false);
    await again.catch(() => undefined);
  });

  it('does not finish on another page what was begun on this one', async () => {
    const browser = openBrowser();
    browser.enter({ id: 1 });
    const { session } = await browser.openTab();
    browser.end();
    const [sent, read] = [change(session), look(session)];
    let given = 0;
    session.onLeftBehind(() => given++);
    await settled();
    session.turnPage();
    await signIn(session, 1);
    await expect(sent).rejects.toMatchObject({ name: 'AbortError' });
    await expect(read).resolves.toEqual({ data: 1 });
    expect(given).toBe(1);
    expect(browser.requests.filter((request) => request.startsWith('PATCH'))).toHaveLength(1);
    expect(session.request.isOpen()).toBe(false);
  });

  it('says so too when somebody has gone to another page and closes the window there, and not of what was only read', async () => {
    const browser = openBrowser();
    browser.enter({ id: 1 });
    const { session } = await browser.openTab();
    browser.end();
    let given = 0;
    session.onLeftBehind(() => given++);
    for (const [ask, lost] of [
      [look, 0],
      [change, 1],
    ] as const) {
      const sent = ask(session);
      await settled();
      session.turnPage();
      session.request.answer(false);
      await expect(sent).rejects.toThrow();
      expect(given).toBe(lost);
    }
  });

  it('waits as long as the server said, also when the window is opened a second time', async () => {
    const browser = openBrowser();
    browser.enter({ id: 1 });
    const { session } = await browser.openTab();
    browser.end();
    browser.refuse('too_many_requests', 840);
    for (let time = 0; time < 2; time++) {
      const sent = change(session);
      await settled();
      await expect(signIn(session, 1)).rejects.toMatchObject({ code: 'too_many_requests', retryAfterSeconds: 840 });
      session.request.answer(false);
      await sent.catch(() => undefined);
    }
    expect(browser.requests.filter((request) => request.startsWith('POST'))).toHaveLength(1);
  });
});

describe('an answer that is overtaken', () => {
  /** A tab whose question who is signed in is under way, and what the server said to it: customer 1. */
  const asking = async () => {
    const browser = openBrowser();
    browser.enter({ id: 1 });
    const tab = await browser.openTab();
    const held = browser.hold();
    browser.say('signed in');
    return { browser, held, ...tab };
  };

  it('does not bring the page back after signing out', async () => {
    const { session, held, loaded, browser } = await asking();
    const late = browser.hold();
    const out = session.signOut();
    late.arrive();
    await out;
    held.arrive();
    await settled();
    expect(session.state()).toEqual({ kind: 'asking' });
    expect(loaded).toEqual(['start']);
  });

  it('does not replace a newer one, whichever arrives first', async () => {
    const { session, held, browser } = await asking();
    browser.enter({ id: 1, operator: true });
    const newer = browser.hold();
    browser.say('signed in');
    newer.arrive();
    await settled();
    held.arrive();
    await settled();
    expect(session.state()).toMatchObject({ session: { csrf_token: 'token-2', account: { operator: true } } });
  });

  it('does not say that nobody is there after a sign-in', async () => {
    const browser = openBrowser();
    const { session } = await browser.openTab();
    const held = browser.hold();
    browser.say('signed in');
    const entering = browser.hold();
    const signing = signIn(session, 1);
    entering.arrive();
    await signing;
    held.arrive();
    await settled();
    expect(session.state()).toMatchObject({ kind: 'somebody', session: { csrf_token: 'token-1' } });
  });

  it('takes nothing away when it fails', async () => {
    const { session, held, browser } = await asking();
    const newer = browser.hold();
    browser.say('signed in');
    held.lose();
    await settled();
    expect(session.state().kind).toBe('somebody');
    newer.arrive();
    await settled();
    expect(session.state().kind).toBe('somebody');
  });

  it('is not enough for a request that was refused after it', async () => {
    const { session, held, browser } = await asking();
    browser.enter({ id: 1 });
    const late = browser.hold();
    const sent = change(session);
    late.arrive();
    await settled();
    // it still says token-1
    held.arrive();
    await expect(sent).resolves.toEqual({ data: 1 });
    expect(browser.requests.filter((request) => request.startsWith('PATCH'))).toEqual([
      'PATCH /me token-1',
      'PATCH /me token-2',
    ]);
  });
});

describe('a tab that cannot find out who is signed in', () => {
  it('shows nothing of the account any longer, and goes on when it can', async () => {
    const browser = openBrowser();
    browser.enter({ id: 1 });
    const { session, loaded } = await browser.openTab();
    browser.end();
    const sent = change(session);
    await settled();
    browser.enter({ id: 2 });
    browser.goAway(true);
    browser.say('signed in');
    await expect(sent).rejects.toMatchObject({ name: 'AbortError' });
    expect(session.state()).toMatchObject({ kind: 'failed', error: { code: 'no_connection' } });
    expect(session.request.isOpen()).toBe(false);
    // what the page still wants does not go out with the cookie of somebody else
    browser.goAway(false);
    const before = browser.requests.length;
    await expect(look(session)).rejects.toMatchObject({ code: 'not_signed_in' });
    expect(browser.requests).toHaveLength(before);
    await session.tryAgain();
    expect(loaded).toEqual(['here']);
  });

  it('keeps the page when only a request was refused: it can neither read nor send', async () => {
    const browser = openBrowser();
    browser.enter({ id: 1 });
    const { session } = await browser.openTab();
    browser.enter({ id: 2 });
    const held = browser.hold();
    const read = look(session);
    await settled();
    const question = browser.hold();
    held.arrive();
    await settled();
    question.lose();
    await expect(read).rejects.toMatchObject({ code: 'no_connection' });
    expect(session.state().kind).toBe('somebody');
    expect(browser.requests.slice(-2)).toEqual(['GET /me token-1', 'GET /session -']);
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

  it.each([
    ['change', change],
    ['read', look],
  ])('begin anew when it is another account, and %s nothing in its name', async (_, work) => {
    const browser = openBrowser();
    browser.enter({ id: 1 });
    const { session, loaded } = await browser.openTab();
    browser.enter({ id: 2 });
    await expect(work(session)).rejects.toMatchObject({ code: 'invalid_csrf_token' });
    expect(loaded).toEqual(['here']);
    expect(session.state().kind).toBe('asking');
    expect(browser.requests.filter((request) => request.includes(' /me '))).toHaveLength(1);
  });

  it('ask once who is signed in for everything that was refused at a time', async () => {
    const browser = openBrowser();
    browser.enter({ id: 1 });
    const { session } = await browser.openTab();
    browser.enter({ id: 1 });
    const first = browser.hold();
    const sent = [change(session), look(session)];
    const slow = browser.hold();
    sent.push(look(session));
    first.arrive();
    await settled();
    // refused as well, but for a token that this page no longer has
    slow.arrive();
    await expect(Promise.all(sent)).resolves.toEqual([{ data: 1 }, { data: 1 }, { data: 1 }]);
    expect(browser.requests.filter((request) => request === 'GET /session -')).toHaveLength(2);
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
    const began = session.start();
    // from this moment, not from the answer
    expect(session.state().kind).toBe('asking');
    await began;
    expect(session.state().kind).toBe('asking');
    expect(loaded).toEqual(['start']);
  });

  it('shows the page again when "back" brings it out of memory and the account is still signed in', async () => {
    const browser = openBrowser();
    browser.enter({ id: 1 });
    const { session, loaded } = await browser.openTab();
    await session.start();
    expect(session.state().kind).toBe('somebody');
    expect(loaded).toEqual([]);
  });
});

it('a ban that comes while a page is open is seen at the next request', async () => {
  const browser = openBrowser();
  browser.enter({ id: 1 });
  const { session } = await browser.openTab();
  browser.grant({ id: 1, banned: true });
  await expect(look(session)).rejects.toMatchObject({ code: 'account_banned' });
  expect(session.state()).toMatchObject({ session: { account: { banned: true } } });
});
