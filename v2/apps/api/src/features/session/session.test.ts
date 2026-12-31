import { createHash, randomBytes } from 'node:crypto';
import { sql } from '@panel/db';
import { afterEach, describe, expect, test } from 'vitest';
import { csrfToken } from '../../access/forgery.ts';
import { endSession, startSession } from '../../sessions/session.ts';
import { problemOf, Visitor } from '../../testing/visitor.ts';
import { storedPassword } from '../../testing/stored.ts';
import { config, testPanel } from './fixture.ts';

const { app, db, database, services, start, visitor, account, signedIn, set, sessionsOf } = await testPanel();
const names = ['rememberMeDuration', 'enable_login_bind_ip', 'enable_login_bind_device'] as const;
afterEach(async () => {
  for (const name of names) await set(name);
});

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;
const change = (
  id: string,
  values: Partial<Record<'pass' | 'email' | 'banned_reason', string>> & { is_admin?: number; is_banned?: number },
) => db.updateTable('user').set(values).where('id', '=', id).execute();

/** Someone who is signed in to the panel with a clock of its own. */
async function withClock(remember = false) {
  const { app: own, clock } = start();
  const { id, email } = await account();
  const someone = new Visitor(own);
  expect((await someone.signIn(email, { remember })).status).toBe(200);
  return { id, email, someone, clock };
}

describe('the cookie', () => {
  test('on https: it goes away with the browser, and only the panel itself can have set it', async () => {
    const { response } = await signedIn();
    const [line = '', ...more] = response.headers.getSetCookie();
    expect(more).toEqual([]);
    expect(line).toMatch(/^__Host-session=[\w-]{43}; Path=\/; Secure; HttpOnly; SameSite=Lax$/);
  });

  test('with "remember": it says for how many seconds, and never until when', async () => {
    const { response } = await signedIn({}, true);
    expect(response.headers.getSetCookie().join('\n')).toMatch(
      /^__Host-session=[\w-]{43}; Max-Age=604800; Path=\/; Secure; HttpOnly; SameSite=Lax$/,
    );
    await set('rememberMeDuration', '30');
    const longer = await signedIn({}, true);
    expect(longer.response.headers.getSetCookie().join('\n')).toContain('; Max-Age=2592000;');
  });

  test('on http, for the local copy: another name, and not Secure', async () => {
    const baseUrl = 'http://localhost:3000';
    const local = new Visitor(start({ config: config({ PANEL_BASE_URL: baseUrl }) }).app);
    local.from = { origin: baseUrl };
    const { email } = await account();
    const response = await local.signIn(email);
    expect(response.headers.getSetCookie().join('\n')).toMatch(/^session=[\w-]{43}; Path=\/; HttpOnly; SameSite=Lax$/);
    expect(await local.status()).toBe(200);
    const gone = await local.send('DELETE', '/api/v1/session');
    expect(gone.headers.getSetCookie()).toEqual(['session=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax']);
  });
});

describe('the token', () => {
  test('is not in the database, only its SHA-256', async () => {
    const { id, visitor: someone } = await signedIn();
    const [row] = await sessionsOf(id);
    expect(row?.token_hash).toBe(createHash('sha256').update(someone.token).digest('hex'));
    const { rows: tables } = await sql<{ name: string }>`
      SELECT table_name AS name FROM information_schema.tables WHERE table_schema = DATABASE()`.execute(db);
    expect(tables.length).toBeGreaterThan(30);
    for (const { name } of tables) {
      const { rows } = await sql`SELECT * FROM ${sql.table(name)}`.execute(db);
      expect([name, JSON.stringify(rows).includes(someone.token)]).toEqual([name, false]);
    }
  });

  test('that is made up, one letter off, empty, cut or very long signs nobody in', async () => {
    const { visitor: someone } = await signedIn();
    const { token } = someone;
    const other = (letter = ''): string => (letter === 'A' ? 'B' : 'A');
    const wrong = [
      randomBytes(32).toString('base64url'),
      other(token[0]) + token.slice(1),
      token.slice(0, -1) + other(token.at(-1)),
      token.toUpperCase(),
      '',
      token.slice(0, -1),
      `${token}A`,
      'A'.repeat(100_000),
      createHash('sha256').update(token).digest('hex'),
      "' OR 1=1 -- ",
      '%00',
    ];
    for (const text of wrong) {
      const thief = visitor();
      thief.cookie = `__Host-session=${text}`;
      expect([text.slice(0, 50), await problemOf(await thief.send('GET', '/api/v1/session'))]).toEqual([
        text.slice(0, 50),
        '401 not_signed_in',
      ]);
    }
    // the name of the local copy's cookie means nothing on https
    const thief = visitor();
    thief.cookie = `session=${token}`;
    expect(await thief.status()).toBe(401);
    expect(await someone.status()).toBe(200);
  });
});

describe('a session ends', () => {
  test('an hour after its last use', async () => {
    const { someone, clock } = await withClock();
    clock.advance(59 * minute);
    expect((await someone.session()).ends_at).toBe('2026-01-31T13:59:00.000Z');
    clock.advance(hour - 1000);
    expect(await someone.status()).toBe(200);
    clock.advance(hour);
    expect(await someone.status()).toBe(401);
    clock.advance(-minute);
    expect(await someone.status()).toBe(200);
  });

  test('24 hours after the sign-in, however much it is used', async () => {
    const { someone, clock } = await withClock();
    for (let i = 0; i < 47; i++) {
      clock.advance(30 * minute);
      expect(await someone.status()).toBe(200);
    }
    expect((await someone.session()).ends_at).toBe('2026-02-01T12:00:00.000Z');
    clock.advance(30 * minute - 1000);
    expect(await someone.status()).toBe(200);
    clock.advance(1000);
    expect(await someone.status()).toBe(401);
  });

  test('with "remember": 7 days after the sign-in, used or not', async () => {
    const { someone, clock } = await withClock(true);
    expect((await someone.session()).ends_at).toBe('2026-02-07T12:00:00.000Z');
    clock.advance(6 * day);
    expect((await someone.session()).ends_at).toBe('2026-02-07T12:00:00.000Z');
    clock.advance(day - 1000);
    expect(await someone.status()).toBe(200);
    clock.advance(1000);
    expect(await someone.status()).toBe(401);
  });

  test('with "remember": after as many days as the operator says', async () => {
    await set('rememberMeDuration', '2');
    const { someone, clock } = await withClock(true);
    await set('rememberMeDuration', '9');
    clock.advance(2 * day - 1000);
    expect(await someone.status()).toBe(200);
    clock.advance(1000);
    expect(await someone.status()).toBe(401);
  });

  test('when the password changes', async () => {
    const { id, email, visitor: someone } = await signedIn();
    const other = visitor();
    await other.signIn(email);
    await change(id, { pass: await storedPassword('another password') });
    expect([await someone.status(), await other.status()]).toEqual([401, 401]);
    expect((await other.signIn(email, { password: 'another password' })).status).toBe(200);
  });

  test('when the same password is stored again, because the stored text is another one', async () => {
    const { id, visitor: someone } = await signedIn();
    await change(id, { pass: await storedPassword('a made-up password 7') });
    expect(await someone.status()).toBe(401);
  });

  test('when the email address changes', async () => {
    const { id, visitor: someone } = await signedIn();
    await change(id, { email: `new-${id}@example.com` });
    expect(await someone.status()).toBe(401);
  });

  test('when the account is deleted, which the session does not prevent', async () => {
    const { id, visitor: someone } = await signedIn();
    const { numDeletedRows } = await db.deleteFrom('user').where('id', '=', id).executeTakeFirst();
    expect(numDeletedRows).toBe(1n);
    expect(await someone.status()).toBe(401);
    expect(await sessionsOf(id)).toHaveLength(1);
  });

  test('before it begins, when the password changes while somebody signs in', async () => {
    const { id, email } = await account();
    const [read] = await db.selectFrom('user').select(['id', 'email', 'pass']).where('id', '=', id).execute();
    await change(id, { pass: await storedPassword('another password') });
    if (!read) throw new Error('the account is not there');
    const someone = visitor();
    const sender = { address: someone.address, browser: someone.browser };
    const { cookie } = await startSession(services, db, { account: read, remember: true, sender, previous: undefined });
    someone.cookie = cookie.split(';')[0] ?? '';
    expect([read.email, someone.token.length, await someone.status()]).toEqual([email, 43, 401]);
  });

  test('when its browser signs in again, also to another account', async () => {
    const { id, visitor: someone } = await signedIn();
    const old = visitor();
    old.cookie = someone.cookie;
    const other = await account();
    expect((await someone.signIn(other.email)).status).toBe(200);
    expect([await old.status(), await sessionsOf(id)]).toEqual([401, []]);
    expect((await someone.session()).account.id).toBe(Number(other.id));
  });
});

describe('the rows of the sessions', () => {
  test('say when it began, was last used and ends, from where, with what, and whether it is remembered', async () => {
    const { id, visitor: someone } = await signedIn({}, true);
    const at = Date.parse('2026-01-31T12:00:00Z') / 1000;
    const [row, ...more] = await sessionsOf(id);
    if (!row) throw new Error('there is no row');
    const { id: number, token_hash: hash, account_fingerprint: fingerprint, ...rest } = row;
    expect([more.length, /^\d+$/.test(number)]).toEqual([0, true]);
    for (const text of [hash, fingerprint]) expect(text).toMatch(/^[0-9a-f]{64}$/);
    expect([rest]).toEqual([
      {
        user_id: id,
        began_at: at,
        used_at: at,
        ends_at: at + (7 * day) / 1000,
        remembered: 1,
        address: someone.address,
        browser: someone.browser,
      },
    ]);
  });

  test('are written once a minute at most', async () => {
    const { id, someone, clock } = await withClock();
    const used = async (): Promise<number | undefined> => (await sessionsOf(id))[0]?.used_at;
    const first = (await used()) ?? 0;
    clock.advance(59_000);
    await someone.status();
    expect(await used()).toBe(first);
    clock.advance(1000);
    await someone.status();
    expect(await used()).toBe(first + 60);
  });

  test('that are over go away when the account signs in again, and no others', async () => {
    const { id, email, someone, clock } = await withClock();
    const other = await withClock();
    const remembered = new Visitor(app);
    await remembered.signIn(email, { remember: true });
    clock.advance(hour);
    expect(await sessionsOf(id)).toHaveLength(2);
    someone.cookie = '';
    await someone.signIn(email);
    expect((await sessionsOf(id)).map(({ remembered: days }) => days)).toEqual([1, 0]);
    expect(await sessionsOf(other.id)).toHaveLength(1);

    const pass = await storedPassword('another password');
    await change(id, { pass });
    await visitor().signIn(email, { password: 'another password' });
    expect(await sessionsOf(id)).toHaveLength(1);
  });
});

describe('who may do what, looked up for each request', () => {
  const mine = '/api/v1/me/x';
  const most = '/api/v1/admin/x';
  const get = async (someone: Visitor, path: string): Promise<string> => problemOf(await someone.send('GET', path));

  test('a customer reaches their own things and no module; an operator reaches every module', async () => {
    const { id, visitor: someone } = await signedIn();
    expect([await get(someone, mine), await get(someone, most)]).toEqual(['200', '403 insufficient_scope']);
    await change(id, { is_admin: 1 });
    expect([await get(someone, mine), await get(someone, most)]).toEqual(['200', '200']);
    expect((await someone.session()).account.operator).toBe(true);
  });

  test('an operator who is one no longer has no module from that moment', async () => {
    const { id, visitor: someone } = await signedIn({ is_admin: 1 });
    expect(await get(someone, most)).toBe('200');
    await change(id, { is_admin: 0 });
    expect(await get(someone, most)).toBe('403 insufficient_scope');
    expect((await someone.session()).account.operator).toBe(false);
  });

  test('whoever is banned may ask why and sign out, and nothing else', async () => {
    const { id, visitor: someone } = await signedIn();
    await change(id, { is_banned: 1, banned_reason: '滥用 "x"' });
    expect(await get(someone, mine)).toBe('403 account_banned');
    expect(await get(someone, most)).toBe('403 account_banned');
    expect(await problemOf(await someone.send('POST', mine))).toBe('403 account_banned');
    expect((await someone.session()).account).toMatchObject({ banned: true, banned_reason: '滥用 "x"' });
    expect((await someone.send('DELETE', '/api/v1/session')).status).toBe(204);
    expect(await someone.status()).toBe(401);
  });

  test('a banned account can sign in, and a banned operator has no module', async () => {
    const { visitor: someone, response } = await signedIn({ is_admin: 1, is_banned: 1 });
    expect(await response.json()).toMatchObject({
      data: { account: { operator: true, banned: true, banned_reason: null } },
    });
    expect(await get(someone, most)).toBe('403 account_banned');
  });
});

describe('the address and the browser', () => {
  test('another address changes nothing when nobody asked for that', async () => {
    const { visitor: someone } = await signedIn();
    for (const value of [undefined, '0']) {
      await set('enable_login_bind_ip', value);
      someone.address = '192.0.2.50';
      expect(await someone.status()).toBe(200);
    }
  });

  test('another address ends the session for good when the setting is on', async () => {
    await set('enable_login_bind_ip', '1');
    const { visitor: someone } = await signedIn();
    const own = someone.address;
    expect(await someone.status()).toBe(200);
    someone.address = '192.0.2.50';
    expect(await someone.status()).toBe(401);
    someone.address = own;
    expect(await someone.status()).toBe(401);
  });

  test('the same address in another spelling, or the one of a node, does not end it', async () => {
    await set('enable_login_bind_ip', '1');
    await db.insertInto('node').values({ ipv4: '192.0.2.60', ipv6: '2001:db8:60::1', password: 'node-60' }).execute();
    const { visitor: someone } = await signedIn();
    const own = someone.address;
    for (const address of [own.toUpperCase(), own.replace('::', ':0::'), '192.0.2.60', '2001:db8:60::1', own]) {
      someone.address = address;
      expect([address, await someone.status()]).toEqual([address, 200]);
    }
    someone.address = '192.0.2.61';
    expect(await someone.status()).toBe(401);
  });

  test('another browser ends the session for good, unless the setting is off', async () => {
    const { visitor: someone } = await signedIn();
    const own = someone.browser;
    await set('enable_login_bind_device', '0');
    someone.browser = 'Another Browser 2.0';
    expect(await someone.status()).toBe(200);
    for (const value of [undefined, '1']) {
      await set('enable_login_bind_device', value);
      const { visitor: next } = await signedIn();
      expect(await next.status()).toBe(200);
      next.browser = 'Another Browser 2.0';
      expect(await next.status()).toBe(401);
      next.browser = own;
      expect(await next.status()).toBe(401);
    }
  });
});

describe('X-CSRF-Token', () => {
  test('missing or wrong: nothing is changed; the right one is in the session', async () => {
    const { visitor: someone } = await signedIn();
    const other = await signedIn();
    const right = someone.csrf;
    const wrong = ['', 'x', other.visitor.csrf, `${right}x`, csrfToken(config().key, someone.token)];
    for (const token of wrong) {
      someone.csrf = token;
      expect(await problemOf(await someone.send('DELETE', '/api/v1/session'))).toBe('403 invalid_csrf_token');
      expect(await problemOf(await someone.send('POST', '/api/v1/me/x'))).toBe('403 invalid_csrf_token');
    }
    expect((await someone.session()).csrf_token).toBe(right);
    someone.csrf = right;
    expect((await someone.send('POST', '/api/v1/me/x')).status).toBe(200);
  });
});

describe('signing out', () => {
  test('ends this session, takes the cookie away, and is no error the second time', async () => {
    const { visitor: someone, email } = await signedIn();
    const other = visitor();
    await other.signIn(email);
    const { cookie } = someone;
    const gone = await someone.send('DELETE', '/api/v1/session');
    expect([gone.status, await gone.text()]).toEqual([204, '']);
    expect(gone.headers.getSetCookie()).toEqual(['__Host-session=; Max-Age=0; Path=/; Secure; HttpOnly; SameSite=Lax']);
    // somebody who kept the cookie has nothing
    someone.cookie = cookie;
    expect(await someone.status()).toBe(401);
    expect((await someone.send('DELETE', '/api/v1/session')).status).toBe(204);
    expect((await someone.send('DELETE', '/api/v1/session')).status).toBe(204);
    expect(await other.status()).toBe(200);
  });

  test('cannot be done by another website', async () => {
    const { visitor: someone } = await signedIn();
    const own = someone.from;
    someone.from = { 'sec-fetch-site': 'cross-site' };
    expect(await problemOf(await someone.send('DELETE', '/api/v1/session'))).toBe('403 cross_site_request');
    someone.from = own;
    expect(await someone.status()).toBe(200);
  });
});

test('a session that ends between two looks at it is a 401, not an error', async () => {
  const { visitor: someone, id } = await signedIn();
  const [row] = await sessionsOf(id);
  const authenticate = async (...args: Parameters<typeof services.authenticate>) => {
    const principal = await services.authenticate(...args);
    await endSession(db, row?.token_hash ?? '');
    return principal;
  };
  const between = new Visitor(start({ authenticate, database }).app, someone.address);
  between.cookie = someone.cookie;
  expect(await problemOf(await between.send('GET', '/api/v1/session'))).toBe('401 not_signed_in');
});

test('a setting that cannot be read is an error in the log, by its name', async () => {
  await set('rememberMeDuration', 'a week');
  const { app: own, logged } = start();
  const { email, id } = await account();
  expect(await problemOf(await new Visitor(own).signIn(email, { remember: true }))).toBe('500 internal_error');
  expect(logged()).toContain('the setting rememberMeDuration must be a whole number');
  expect(logged()).not.toContain('a week');
  expect(await sessionsOf(id)).toEqual([]);
  // it stands in the way of nobody who does not ask to be remembered
  expect((await new Visitor(own).signIn(email)).status).toBe(200);
});
