import type { NewSession, Session } from '@panel/contract';
import { createClient, type ApiClient, type ClientOptions, type Standing } from '../api/client.ts';
import { failedWith } from '../api/problem.ts';
import { isObject, isText, isWhole, isYesOrNo, orNull, readData, readNothing } from '../api/read.ts';
import { createSignInRequest, type SignInRequest } from '../components/sign-in-request.ts';
import { createPatience } from './patience.ts';

const readSession = readData(
  isObject<Session>({
    account: isObject<Session['account']>({
      id: isWhole,
      name: isText,
      email: isText,
      operator: isYesOrNo,
      banned: isYesOrNo,
      banned_reason: orNull(isText),
    }),
    ends_at: isText,
    csrf_token: isText,
  }),
);

export type Account = Session['account'];

/** What is known of who uses this browser. */
export type SessionState =
  | { readonly kind: 'asking' }
  | { readonly kind: 'nobody' }
  /** Nobody knows: no connection, or the server failed. */
  | { readonly kind: 'failed'; readonly error: unknown }
  | { readonly kind: 'somebody'; readonly session: Session };

/** How to end a try to sign in. */
export interface SignInSignals {
  /** The person has left: a try that is under way ends too. */
  readonly gone: AbortSignal;
  /** The person has changed something: nothing more is sent by itself. */
  readonly stop: AbortSignal;
}

/** What tabs of one browser tell each other, and nothing more. Who it is, each asks the server. */
export type Message = 'signed in' | 'signed out';

/** What a session needs of the browser. */
export interface Surroundings {
  readonly fetch?: ClientOptions['fetch'];
  /** The other tabs. */
  readonly channel: {
    readonly tell: (message: Message) => void;
    readonly listen: (hear: (message: unknown) => void) => void;
  };
  /** Loads the first page of the app, or the same page, from nothing. Nothing that any code kept is there afterwards. */
  readonly loadAnew: (where: 'start' | 'here') => void;
  /** Whether the person has just done something on the page. */
  readonly isAtWork: () => boolean;
}

export interface AppSession {
  readonly subscribe: (changed: () => void) => () => void;
  readonly state: () => SessionState;
  /** For everything the pages ask. It asks to sign in again when the session has ended. */
  readonly api: ApiClient;
  /** Opens the window that asks to sign in again. */
  readonly request: SignInRequest;
  /** Asks the server who is signed in, with an empty page until it answers. */
  readonly start: () => Promise<void>;
  /** The same for somebody who sees that it failed. Fails when it fails again. */
  readonly tryAgain: () => Promise<void>;
  readonly signIn: (given: NewSession, signals: SignInSignals) => Promise<void>;
  /** Somebody goes to another page of the app. What they left unfinished on this one is not finished without them. */
  readonly turnPage: () => void;
  /** Calls each time when a change was given up, because its page had been left. Nothing else says so. */
  readonly onLeftBehind: (tell: () => void) => () => void;
  /** Says once that somebody has just come in, so that the page which opens can say where they are. */
  readonly hasComeIn: () => boolean;
  /** Fails while the session may still live. */
  readonly signOut: () => Promise<void>;
  /** Whether the last sign-in was to be remembered, as far as this page can tell. */
  readonly isRemembered: () => boolean;
}

/** Without "remember" a session ends an hour after its last use, so one that has longer to live was remembered. */
const longestForgottenMs = 2 * 60 * 60 * 1000;

/**
 * Who is signed in, and the token that belongs to it. Both are in memory only.
 *
 * One load of a page serves one account. For another account, and after signing out, the page is loaded anew: whatever
 * the pages and the libraries kept is gone then, and no page has to remember to forget.
 */
export function createSession({ fetch, channel, loadAnew, isAtWork }: Surroundings): AppSession {
  let state: SessionState = { kind: 'asking' };
  /** The account that this page has shown something of. */
  let served: number | null = null;
  let remembered: boolean | null = null;
  /** The person closed the window that asks again, and has not signed in since. */
  let declined = false;
  /** Counts what happens in this tab: each question who is signed in, each sign-in, and that the page is left. */
  let turn = 0;
  /** The latest look at who is signed in, while it is under way. */
  let looking: Promise<void> | null = null;
  let page = 0;
  let cameIn = false;

  const watchers = new Set<() => void>();
  const tellers = new Set<() => void>();
  const become = (next: SessionState): void => {
    state = next;
    for (const watcher of watchers) watcher();
  };
  const leave = (where: 'start' | 'here'): void => {
    turn++;
    become({ kind: 'asking' });
    loadAnew(where);
  };

  const request = createSignInRequest();
  const patiently = createPatience();
  const own = fetch ? { fetch } : {};
  // asks for nothing by itself and sends no token: it is what finds out who is signed in, and what signs in
  const plain = createClient(own);

  /**
   * Asks the server who is signed in. Nobody else asks, so this is the one place that sees to it that an answer counts
   * only when nothing newer has happened in this tab. Otherwise it is "outdated", and so is a failure.
   */
  async function askServer(): Promise<Session | 'nobody' | 'outdated'> {
    const mine = ++turn;
    try {
      const session = await plain.get('/session', readSession);
      return mine === turn ? session : 'outdated';
    } catch (error) {
      if (mine !== turn) return 'outdated';
      if (failedWith(error, 'not_signed_in')) return 'nobody';
      throw error;
    }
  }

  /** Takes over what the server says. It says no when the page has to begin anew, because this is somebody else. */
  const take = (session: Session): boolean => {
    if (served !== null && served !== session.account.id) {
      leave('here');
      return false;
    }
    if (state.kind === 'nobody' || state.kind === 'failed') cameIn = true;
    served = session.account.id;
    declined = false;
    become({ kind: 'somebody', session });
    return true;
  };

  async function findOut(): Promise<void> {
    let answer: Session | 'nobody' | 'outdated';
    try {
      answer = await askServer();
    } catch (error) {
      // Nobody can say whether the page belongs to whoever sits here by now, so it is not shown any longer.
      hide({ kind: 'failed', error });
      throw error;
    }
    if (answer === 'outdated') return;
    if (answer !== 'nobody') {
      // a window that asks here has nothing left to ask for
      if (take(answer)) request.answer(true);
    } else if (served === null) become({ kind: 'nobody' });
    // the page came back from the memory of the browser, and in between somebody signed out
    else leave('start');
  }

  /** Finds out who is signed in and shows that. Fails when nobody can tell. */
  function look(): Promise<void> {
    const mine = findOut().finally(() => {
      if (looking === mine) looking = null;
    });
    looking = mine;
    return mine;
  }

  /** Takes the page away, with everything that it still wanted. */
  function hide(next: SessionState): void {
    page++;
    become(next);
    request.answer(false);
  }

  async function signInAgain(method: string): Promise<boolean> {
    if (state.kind !== 'somebody') return false;
    // a page that refreshes itself must not bring the window back that somebody has just closed
    if (declined && method === 'GET' && !isAtWork()) return false;
    const didSignIn = await request.ask();
    if (!didSignIn) declined = true;
    return didSignIn;
  }

  const token = (): string | null => (state.kind === 'somebody' ? state.session.csrf_token : null);
  const notLooking = async (): Promise<void> => {
    while (looking) await looking.catch(() => undefined);
  };

  /** For a request that was refused. When the server does not answer, the page stays: it can neither read nor send. */
  async function renewSession(): Promise<Standing> {
    const refused = token();
    // what this tab is finding out already may be all that is missing
    await notLooking();
    if (token() === refused) {
      const answer = await askServer();
      if (answer === 'nobody') return answer;
      if (answer !== 'outdated') return take(answer) ? 'same' : 'other';
      await notLooking();
    }
    return token() === null ? 'other' : 'same';
  }

  const api = createClient({
    ...own,
    csrfToken: token,
    page: () => page,
    leftBehind: () => {
      for (const tell of tellers) tell();
    },
    signInAgain,
    renewSession,
  });

  channel.listen((message) => {
    if (message === 'signed out' && state.kind === 'nobody') return;
    if (message === 'signed out' && state.kind === 'somebody') leave('start');
    // when it fails, the page says so
    else look().catch(() => undefined);
  });

  return {
    subscribe: (changed) => {
      watchers.add(changed);
      return () => {
        watchers.delete(changed);
      };
    },
    state: () => state,
    api,
    request,
    start: async () => {
      hide({ kind: 'asking' });
      await look().catch(() => undefined);
    },
    tryAgain: look,
    signIn: async (given, { gone, stop }) => {
      const send = (): Promise<Session> => plain.send('POST', '/session', readSession, { body: given, signal: gone });
      const session = await patiently(given.email, send, AbortSignal.any([gone, stop]));
      turn++;
      remembered = given.remember ?? false;
      channel.tell('signed in');
      if (take(session)) request.answer(true);
    },
    signOut: async () => {
      await api.send('DELETE', '/session', readNothing);
      channel.tell('signed out');
      leave('start');
    },
    turnPage: () => {
      page++;
    },
    onLeftBehind: (tell) => {
      tellers.add(tell);
      return () => {
        tellers.delete(tell);
      };
    },
    hasComeIn: () => {
      const did = cameIn;
      cameIn = false;
      return did;
    },
    isRemembered: () => {
      if (remembered !== null) return remembered;
      return state.kind === 'somebody' && Date.parse(state.session.ends_at) - Date.now() > longestForgottenMs;
    },
  };
}
