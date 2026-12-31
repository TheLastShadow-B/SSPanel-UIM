import type { NewSession, Session } from '@panel/contract';
import { createClient, type ApiClient, type ClientOptions } from '../api/client.ts';
import { failedWith } from '../api/problem.ts';
import { isObject, isText, isWhole, isYesOrNo, orNull, readData, readNothing } from '../api/read.ts';
import { createSignInRequest, type SignInRequest } from '../components/sign-in-request.ts';
import { patiently } from './patience.ts';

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
  /** Counts the questions, because only the answer to the last one counts. */
  let asked = 0;

  const watchers = new Set<() => void>();
  const become = (next: SessionState): void => {
    state = next;
    for (const watcher of watchers) watcher();
  };
  const leave = (where: 'start' | 'here'): void => {
    asked++;
    become({ kind: 'asking' });
    loadAnew(where);
  };
  const token = (): string | null => (state.kind === 'somebody' ? state.session.csrf_token : null);

  const request = createSignInRequest();
  const base = { csrfToken: token, ...(fetch && { fetch }) };
  // asks for nothing by itself: it is what signs in
  const plain = createClient(base);
  const askServer = (): Promise<Session> => plain.get('/session', readSession);

  /** Takes over what the server says. It says no when the page has to begin anew, because this is somebody else. */
  const take = (session: Session): boolean => {
    if (served !== null && served !== session.account.id) {
      leave('here');
      return false;
    }
    served = session.account.id;
    declined = false;
    become({ kind: 'somebody', session });
    return true;
  };

  async function ask(): Promise<void> {
    const turn = ++asked;
    try {
      const session = await askServer();
      if (turn === asked) take(session);
    } catch (error) {
      if (turn !== asked) return;
      if (!failedWith(error, 'not_signed_in')) {
        become({ kind: 'failed', error });
        throw error;
      }
      // the page came back from the memory of the browser, and in between somebody signed out
      if (served !== null) leave('start');
      else become({ kind: 'nobody' });
    }
  }

  async function signInAgain(method: string): Promise<boolean> {
    if (state.kind !== 'somebody') return false;
    // a page that refreshes itself must not bring the window back that somebody has just closed
    if (declined && method === 'GET' && !isAtWork()) return false;
    const didSignIn = await request.ask();
    if (!didSignIn) declined = true;
    return didSignIn;
  }

  async function renewSession(): Promise<boolean> {
    let session: Session;
    try {
      session = await askServer();
    } catch (error) {
      if (failedWith(error, 'not_signed_in')) return signInAgain('POST');
      throw error;
    }
    return take(session);
  }

  const api = createClient({ ...base, signInAgain, renewSession });

  /** Another tab signed in. The window here has nothing left to ask for, and a page that waits for somebody goes on. */
  async function follow(): Promise<void> {
    if (state.kind !== 'somebody') {
      await ask();
      return;
    }
    if (take(await askServer())) request.answer(true);
  }

  channel.listen((message) => {
    if (message === 'signed out' && state.kind === 'nobody') return;
    if (message === 'signed out' && state.kind === 'somebody') leave('start');
    // when it fails, the next request of this page finds out by itself
    else follow().catch(() => undefined);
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
      become({ kind: 'asking' });
      await ask().catch(() => undefined);
    },
    tryAgain: ask,
    signIn: async (given, { gone, stop }) => {
      const send = (): Promise<Session> => plain.send('POST', '/session', readSession, { body: given, signal: gone });
      const session = await patiently(send, AbortSignal.any([gone, stop]));
      asked++;
      remembered = given.remember ?? false;
      channel.tell('signed in');
      if (take(session)) request.answer(true);
    },
    signOut: async () => {
      await api.send('DELETE', '/session', readNothing);
      channel.tell('signed out');
      leave('start');
    },
    isRemembered: () => {
      if (remembered !== null) return remembered;
      return state.kind === 'somebody' && Date.parse(state.session.ends_at) - Date.now() > longestForgottenMs;
    },
  };
}
