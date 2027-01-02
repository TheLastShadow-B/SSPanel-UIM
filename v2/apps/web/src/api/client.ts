import { ApiProblem, clientCodes, readProblem } from './problem.ts';
import type { Read } from './read.ts';
import { serverClock, type ServerClock } from './server-clock.ts';

export type { Read } from './read.ts';

export interface SendOptions {
  readonly body?: unknown;
  readonly search?: Readonly<Record<string, string | number | boolean | undefined>>;
  readonly signal?: AbortSignal;
  /** Makes a repeated request count once. Give one for every request that creates something. */
  readonly idempotencyKey?: string;
}

export interface ClientOptions {
  /** Where the API lives, without a slash at the end. */
  readonly base?: string;
  readonly fetch?: typeof fetch;
  /** Is told what time each answer says. */
  readonly clock?: ServerClock;
  /**
   * The token that goes with the login. Every request carries it, one that reads too: by it the server sees that the
   * browser has another login by now, and refuses. Null means that this page shows nobody, and then nothing is sent.
   */
  readonly csrfToken?: () => string | null;
  /** Which page is open. What a page sent is not sent again when the person has gone to another one meanwhile. */
  readonly page?: () => number;
  /** A change was given up, because the person had left the page that could have said so. */
  readonly leftBehind?: () => void;
  /**
   * The session has ended. Ask the person to sign in again, on top of the page they are on, and say whether they did.
   * The request is then sent once more, so nothing they typed is lost. However many requests find out at a time, this is
   * asked once.
   */
  readonly signInAgain?: (method: Method) => Promise<boolean>;
  /**
   * The server knows this browser by another session than this page does, or the account may no longer do this. Find
   * out how things stand, once for all requests. When it is the same account, a request that came with the token of the
   * old session is sent again.
   */
  readonly renewSession?: () => Promise<Standing>;
}

/** Who is signed in, seen from a page that shows somebody. "other" is also the answer when nobody can tell. */
export type Standing = 'same' | 'nobody' | 'other';

export type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface ApiClient {
  send<T>(method: Method, path: string, read: Read<T>, options?: SendOptions): Promise<T>;
  get<T>(path: string, read: Read<T>, options?: Omit<SendOptions, 'body' | 'idempotencyKey'>): Promise<T>;
}

const noConnection = (cause: unknown): ApiProblem =>
  new ApiProblem(
    { title: 'no connection', status: 0, code: clientCodes.noConnection, errors: [], request_id: null },
    null,
    cause,
  );

/** The same answer that the server gives, without asking it. */
export const nobodyHere = (): ApiProblem =>
  new ApiProblem({ title: 'nobody is signed in', status: 401, code: 'not_signed_in', errors: [], request_id: null });

const unreadable = (status: number, cause: unknown): ApiProblem =>
  new ApiProblem(
    { title: 'unreadable answer', status, code: clientCodes.unreadable, errors: [], request_id: null },
    null,
    cause,
  );

/** A number of any length, so that whoever says it is still known to have said one. */
function seconds(header: string | null): number | null {
  if (header === null || !/^\d+$/.test(header)) return null;
  return Math.min(Number(header), 999_999);
}

/** Everybody who asks while the work is under way waits for the same answer. */
function shared<Given extends unknown[], T>(work: (...given: Given) => Promise<T>): (...given: Given) => Promise<T> {
  let underWay: Promise<T> | null = null;
  return (...given) => {
    underWay ??= work(...given).finally(() => {
      underWay = null;
    });
    return underWay;
  };
}

export function createClient(options: ClientOptions = {}): ApiClient {
  const base = options.base ?? '/api/v1';
  const send = options.fetch ?? ((input, init) => fetch(input, init));
  const clock = options.clock ?? serverClock;
  const signInAgain = shared(options.signInAgain ?? (() => Promise.resolve(false)));
  const renewSession = shared(options.renewSession ?? (() => Promise.resolve<Standing>('other')));
  const tokenNow = (): string | null => options.csrfToken?.() ?? null;

  /** What belonged to the page and to the session when a request was sent. */
  const circumstances = () => ({ token: tokenNow(), page: options.page?.() });
  type Circumstances = ReturnType<typeof circumstances>;

  /** Asks to sign in again, and says whether the request can go out again. */
  async function byWindow(method: Method, sent: Circumstances): Promise<boolean> {
    const didSignIn = await signInAgain(method);
    // what somebody began on a page that they have left since is not finished behind their back
    if (method !== 'GET' && options.page?.() !== sent.page) {
      options.leftBehind?.();
      throw new DOMException('the page was left', 'AbortError');
    }
    return didSignIn;
  }

  /** Puts right what the code names, if the session is at fault, and says whether the request can go out again. */
  async function putRight(code: string, method: Method, sent: Circumstances): Promise<boolean> {
    switch (code) {
      case 'not_signed_in':
      case 'invalid_csrf_token': {
        const token = tokenNow();
        // somebody has signed in again since it was sent, so the refusal is about a session that is over
        if (token !== null && token !== sent.token) return true;
        const standing = code === 'not_signed_in' ? 'nobody' : await renewSession();
        return standing === 'nobody' ? byWindow(method, sent) : standing === 'same';
      }
      case 'account_banned':
      case 'insufficient_scope':
        // the page changes with the account; the request itself stays refused
        await renewSession();
        return false;
      default:
        return false;
    }
  }

  async function fetchOnce(method: Method, path: string, given: SendOptions, token: string | null): Promise<Response> {
    const search = new URLSearchParams();
    for (const [name, value] of Object.entries(given.search ?? {})) {
      if (value !== undefined) search.set(name, String(value));
    }
    const headers: Record<string, string> = { Accept: 'application/json, application/problem+json' };
    if (given.body !== undefined) headers['Content-Type'] = 'application/json';
    if (given.idempotencyKey !== undefined) headers['Idempotency-Key'] = given.idempotencyKey;
    if (token !== null) headers['X-CSRF-Token'] = token;
    const query = search.toString();
    const askedAt = Date.now();
    try {
      const response = await send(`${base}${path}${query ? `?${query}` : ''}`, {
        method,
        headers,
        credentials: 'same-origin',
        ...(given.body === undefined ? {} : { body: JSON.stringify(given.body) }),
        ...(given.signal ? { signal: given.signal } : {}),
      });
      clock.hear(response.headers.get('date'), askedAt, Date.now());
      return response;
    } catch (error) {
      given.signal?.throwIfAborted();
      throw noConnection(error);
    }
  }

  async function once<T>(
    method: Method,
    path: string,
    read: Read<T>,
    given: SendOptions,
    token = tokenNow(),
  ): Promise<T> {
    if (options.csrfToken && token === null) throw nobodyHere();
    const response = await fetchOnce(method, path, given, token);
    let text: string;
    try {
      text = await response.text();
    } catch (error) {
      given.signal?.throwIfAborted();
      throw noConnection(error);
    }
    let body: unknown;
    try {
      body = text === '' ? undefined : JSON.parse(text);
    } catch (error) {
      if (response.ok) throw unreadable(response.status, error);
    }
    if (!response.ok) {
      throw new ApiProblem(readProblem(response.status, body), seconds(response.headers.get('retry-after')));
    }
    try {
      return read(body);
    } catch (error) {
      throw unreadable(response.status, error);
    }
  }

  const client: ApiClient = {
    async send<T>(method: Method, path: string, read: Read<T>, given: SendOptions = {}): Promise<T> {
      const sent = circumstances();
      try {
        return await once(method, path, read, given, sent.token);
      } catch (error) {
        if (!(error instanceof ApiProblem) || !(await putRight(error.code, method, sent))) throw error;
      }
      given.signal?.throwIfAborted();
      return once(method, path, read, given);
    },
    get: (path, read, given) => client.send('GET', path, read, given),
  };
  return client;
}
