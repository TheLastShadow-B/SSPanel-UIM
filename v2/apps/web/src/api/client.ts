import { ApiProblem, clientCodes, readProblem } from './problem.ts';

/** Checks an answer and gives it its type. It throws when the answer is not what was promised. */
export type Read<T> = (body: unknown) => T;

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
  /** The token that goes with the login, sent with every request that changes something. */
  readonly csrfToken?: () => string | null;
  /**
   * The session has ended. Ask the person to sign in again, on top of the page they are on, and say whether they did.
   * The request is then sent once more, so nothing they typed is lost.
   */
  readonly signInAgain?: () => Promise<boolean>;
}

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

const unreadable = (status: number, cause: unknown): ApiProblem =>
  new ApiProblem(
    { title: 'unreadable answer', status, code: clientCodes.unreadable, errors: [], request_id: null },
    null,
    cause,
  );

function seconds(header: string | null): number | null {
  if (header === null || !/^\d{1,6}$/.test(header)) return null;
  return Number(header);
}

export function createClient(options: ClientOptions = {}): ApiClient {
  const base = options.base ?? '/api/v1';
  const send = options.fetch ?? ((input, init) => fetch(input, init));
  // several requests can fail at the same moment; the person is asked once
  let asking: Promise<boolean> | null = null;
  const signInAgain = (): Promise<boolean> => {
    asking ??= (options.signInAgain?.() ?? Promise.resolve(false)).finally(() => {
      asking = null;
    });
    return asking;
  };

  async function once(method: Method, path: string, given: SendOptions): Promise<Response> {
    const search = new URLSearchParams();
    for (const [name, value] of Object.entries(given.search ?? {})) {
      if (value !== undefined) search.set(name, String(value));
    }
    const headers: Record<string, string> = { Accept: 'application/json, application/problem+json' };
    if (given.body !== undefined) headers['Content-Type'] = 'application/json';
    if (given.idempotencyKey !== undefined) headers['Idempotency-Key'] = given.idempotencyKey;
    const token = method === 'GET' ? null : (options.csrfToken?.() ?? null);
    if (token !== null) headers['X-CSRF-Token'] = token;
    const query = search.toString();
    try {
      return await send(`${base}${path}${query ? `?${query}` : ''}`, {
        method,
        headers,
        credentials: 'same-origin',
        ...(given.body === undefined ? {} : { body: JSON.stringify(given.body) }),
        ...(given.signal ? { signal: given.signal } : {}),
      });
    } catch (error) {
      given.signal?.throwIfAborted();
      throw noConnection(error);
    }
  }

  const client: ApiClient = {
    async send<T>(method: Method, path: string, read: Read<T>, given: SendOptions = {}): Promise<T> {
      let response = await once(method, path, given);
      if (response.status === 401 && (await signInAgain())) response = await once(method, path, given);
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
    },
    get: (path, read, given) => client.send('GET', path, read, given),
  };
  return client;
}
