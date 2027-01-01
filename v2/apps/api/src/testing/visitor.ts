import { problem, session as answer } from '@panel/contract';
import type { Database } from '@panel/db';
import type { App } from '../app.ts';
import { baseUrl } from './harness.ts';
import { storedPassword } from './stored.ts';

export const password = 'a made-up password 7';
const usual = await storedPassword(password);

let accounts = 0;

/** Adds an account, with `password` unless the test says otherwise. Returns its number, as the database prints it. */
export async function addAccount(
  database: Database,
  more: Partial<Record<'email' | 'pass' | 'user_name' | 'banned_reason', string>> & {
    readonly is_admin?: number;
    readonly is_banned?: number;
  } = {},
): Promise<{ readonly id: string; readonly email: string }> {
  const name = `account-${String(++accounts)}`;
  const row = {
    user_name: name,
    email: `${name}@example.com`,
    pass: usual,
    passwd: name,
    uuid: crypto.randomUUID(),
    port: 1024,
    api_token: name,
    ...more,
  };
  const { insertId } = await database.unit().insertInto('user').values(row).executeTakeFirstOrThrow();
  return { id: String(insertId), email: row.email };
}

let visitors = 0;

/**
 * Somebody with a browser: it keeps the cookies, sends the token against forged requests, and has an address in a
 * network of its own. The address arrives in X-Forwarded-For, so the configuration must trust 127.0.0.1.
 */
export class Visitor {
  readonly #app: App;
  address: string;
  browser = 'Made-up Browser 1.0';
  /** The cookie of the session, name and value, as the browser sends it. */
  cookie = '';
  /** The one that says to which accounts this browser has signed in before. */
  known = '';
  csrf = '';
  /** Ends when somebody closes the page while they wait. */
  gone: AbortSignal | undefined;
  /** What the browser says about the page that sent the request. */
  from: Readonly<Record<string, string>> = { 'sec-fetch-site': 'same-origin', origin: baseUrl };

  constructor(app: App, address = `2001:db8:0:${(++visitors).toString(16)}::1`) {
    this.#app = app;
    this.address = address;
  }

  /** The token in the cookie. */
  get token(): string {
    return this.cookie.slice(this.cookie.indexOf('=') + 1);
  }

  async send(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Response> {
    const response = await this.#app.request(path, {
      method,
      headers: {
        'x-forwarded-for': this.address,
        'user-agent': this.browser,
        ...this.from,
        ...((this.cookie !== '' || this.known !== '') && {
          cookie: ['other=1', this.known, this.cookie].filter(Boolean).join('; '),
        }),
        // who is signed in is asked without it: that is how a page learns of a new one
        ...(this.csrf !== '' && `${method} ${path}` !== 'GET /api/v1/session' && { 'x-csrf-token': this.csrf }),
        ...(body !== undefined && { 'content-type': 'application/json' }),
        ...headers,
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
      ...(this.gone && { signal: this.gone }),
    });
    for (const line of response.headers.getSetCookie()) {
      const [pair = ''] = line.split(';');
      const value = /Max-Age=0(;|$)/.test(line) ? '' : pair;
      if (/^(__Host-)?known=/.test(pair)) this.known = value;
      else this.cookie = value;
    }
    return response;
  }

  async signIn(
    email: string,
    more: { readonly password?: string; readonly remember?: boolean } = {},
  ): Promise<Response> {
    const response = await this.send('POST', '/api/v1/session', { email, password, ...more });
    if (response.status === 200) this.csrf = answer.parse(await response.clone().json()).data.csrf_token;
    return response;
  }

  /** The status that the question gets who is signed in. */
  async status(): Promise<number> {
    return (await this.send('GET', '/api/v1/session')).status;
  }

  async session() {
    return answer.parse(await (await this.send('GET', '/api/v1/session')).json()).data;
  }
}

/** The status of an answer and, when it is a failure, its code. */
export async function problemOf(response: Response): Promise<string> {
  if (response.ok) return String(response.status);
  return `${response.status} ${problem.parse(await response.json()).code}`;
}
