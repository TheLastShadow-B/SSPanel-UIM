import { problem, session } from '@panel/contract';
import { afterEach, describe, expect, test } from 'vitest';
import { baseUrl } from '../../testing/harness.ts';
import { phpHashes } from '../../testing/php-hashes.ts';
import { password, problemOf, Visitor } from '../../testing/visitor.ts';
import { storedPassword } from '../../testing/stored.ts';
import { config, testPanel } from './fixture.ts';

const { app, db, logged, start, visitor, account, signedIn, set, sessionsOf, clock } = await testPanel();
afterEach(() => set('login_log'));

const wrong = '401 wrong_email_or_password';

test('an account signs in, and hears who it is', async () => {
  const { id, email } = await account({ user_name: '小明 <b>', is_admin: 1 });
  const response = await visitor().signIn(email);
  expect(response.status).toBe(200);
  const { account: who, csrf_token: csrf, ends_at: ends } = session.strict().parse(await response.json()).data;
  expect(who).toEqual({ id: Number(id), name: '小明 <b>', email, operator: true, banned: false, banned_reason: null });
  expect(ends).toBe('2026-01-31T13:00:00.000Z');
  expect(csrf).toMatch(/^[\w-]{43}$/);
});

describe('the email address', () => {
  test('capital letters and spaces around it make no difference, typed or stored', async () => {
    await account({ email: 'Capital.Letters@Example.com' });
    await account({ email: 'space.behind@example.com ' });
    for (const typed of ['capital.letters@example.com', ' CAPITAL.letters@EXAMPLE.com\t', 'space.behind@example.com']) {
      expect([typed, (await visitor().signIn(typed)).status]).toEqual([typed, 200]);
    }
  });

  test('an accent makes it another one, typed or stored', async () => {
    await account({ email: 'jose@example.com' });
    await account({ email: 'zoë@example.com' });
    await account({ email: 'strasse@example.com' });
    for (const typed of [
      'straße@example.com',
      'josé@example.com',
      'josè@example.com',
      'zoe@example.com',
      'ｊｏｓｅ@example.com',
    ]) {
      expect([typed, await problemOf(await visitor().signIn(typed))]).toEqual([typed, wrong]);
    }
    for (const typed of ['jose@example.com', 'zoë@example.com', 'ZOË@example.com']) {
      expect([typed, (await visitor().signIn(typed)).status]).toEqual([typed, 200]);
    }
  });
});

describe('a wrong password and an unknown account', () => {
  test('get the same answer, byte for byte', async () => {
    const { email } = await account();
    const answers = await Promise.all(
      [
        [email, 'a wrong one'],
        [email, ''],
        ['nobody@example.com', password],
      ].map(async ([typed = '', text = '']) => {
        const response = await visitor().signIn(typed, { password: text });
        const id = response.headers.get('x-request-id') ?? '';
        const bytes = `${response.status}\n${JSON.stringify([...response.headers])}\n${await response.text()}`;
        // the number of the request is the one thing that is different every time
        return bytes.replaceAll(id, 'x'.repeat(id.length));
      }),
    );
    expect(new Set(answers).size).toBe(1);
    expect(answers[0]).toContain('wrong_email_or_password');
    expect(answers[0]).not.toContain('set-cookie');
  });

  test('leave the session alone that the browser has', async () => {
    const { visitor, email } = await signedIn();
    expect((await visitor.signIn(email, { password: 'x' })).status).toBe(401);
    expect(await visitor.status()).toBe(200);
  });
});

describe('the stored password', () => {
  test('of every kind that PHP made can be used, whatever kind the configuration names', async () => {
    const hashes = phpHashes().filter(({ name }) => name === 'Chinese');
    expect(hashes).toHaveLength(8);
    for (const { form, salt, hash, right } of hashes) {
      // each time a kind that is not the one of the hash
      const PANEL_PASSWORD_METHOD = form.startsWith('SHA') ? 'bcrypt' : 'sha3';
      const other = start({ config: config({ PANEL_PASSWORD_METHOD, PANEL_PASSWORD_SALT: salt }) });
      const { email } = await account({ pass: hash });
      const response = await new Visitor(other.app).signIn(email, { password: right[0] ?? '' });
      expect([form, response.status]).toEqual([form, 200]);
    }
  });

  test('that is damaged or of an unknown kind refuses like a wrong one, and the log names the account', async () => {
    for (const pass of [
      '',
      'none',
      password,
      (await storedPassword(password)).slice(0, -1),
      '$2y$99$' + '.'.repeat(53),
    ]) {
      const { id, email } = await account({ pass });
      expect([pass, await problemOf(await visitor().signIn(email))]).toEqual([pass, wrong]);
      expect(logged()).toContain(`"account":${id},"msg":"the stored password of this account cannot be read"`);
    }
    expect(logged()).not.toContain('$2y$');
    expect(logged()).not.toContain(password);
  });

  test('is not written again', async () => {
    const pass = await storedPassword(password);
    const { id } = await signedIn({ pass });
    expect(await db.selectFrom('user').select('pass').where('id', '=', id).execute()).toEqual([{ pass }]);
  });
});

describe('a second step', () => {
  const add = (userid: string, type: string | null) =>
    db
      .insertInto('mfa_devices')
      .values({ userid: Number(userid), type, body: '{}', created_at: '2026-01-01 00:00:00' })
      .execute();

  test.each(['totp', 'fido', 'TOTP', 'Passkey', 'something new', '', null])(
    'of the kind %j: no session, and only the right password hears why',
    async (type) => {
      const { id, email } = await account();
      await add(id, 'passkey');
      await add(id, type);
      const someone = visitor();
      expect(await problemOf(await someone.signIn(email, { password: 'x' }))).toBe(wrong);
      for (const remember of [false, true]) {
        const refused = await someone.signIn(email, { remember });
        expect([remember, refused.headers.getSetCookie()]).toEqual([remember, []]);
        expect([remember, await problemOf(refused)]).toEqual([remember, '403 second_step_required']);
      }
      expect(await sessionsOf(id)).toEqual([]);
    },
  );

  test('is not what a passkey is', async () => {
    const { id, email } = await account();
    await add(id, 'passkey');
    expect((await visitor().signIn(email)).status).toBe(200);
  });
});

describe('what is written down', () => {
  const linesOf = (ip: string) =>
    db.selectFrom('login_ip').select(['userid', 'ip', 'datetime', 'type']).where('ip', '=', ip).orderBy('id').execute();
  const datetime = clock.now().getTime() / 1000;

  test('every try, as the old panel writes it, when the operator wants that', async () => {
    await set('login_log', '1');
    const { id, email } = await account();
    const someone = visitor('192.0.2.77');
    await someone.signIn(email, { password: 'x' });
    await someone.signIn('nobody@example.com');
    await someone.signIn(email);
    const line = { ip: '192.0.2.77', datetime };
    expect(await linesOf('192.0.2.77')).toEqual([
      { ...line, userid: id, type: 1 },
      { ...line, userid: '0', type: 1 },
      { ...line, userid: id, type: 0 },
    ]);
  });

  test('no try, when the setting is off or not there', async () => {
    const { email } = await account();
    const someone = visitor('192.0.2.78');
    for (const value of ['0', undefined]) {
      await set('login_log', value);
      await someone.signIn(email, { password: 'x' });
      await someone.signIn(email);
    }
    expect(await linesOf('192.0.2.78')).toEqual([]);
  });

  test('the time of the last sign-in, and only of one that worked', async () => {
    const { id, email } = await account();
    const last = async () =>
      (await db.selectFrom('user').select('last_login_time').where('id', '=', id).executeTakeFirst())?.last_login_time;
    await visitor().signIn(email, { password: 'x' });
    expect(await last()).toBe(0);
    await visitor().signIn(email);
    expect(await last()).toBe(datetime);
  });
});

describe('a request from another website', () => {
  const other = [
    { 'sec-fetch-site': 'cross-site', origin: 'https://other.example.com' },
    { 'sec-fetch-site': 'same-site', origin: 'https://other.example.com' },
    { origin: 'https://other.example.com' },
    { origin: 'null' },
    {},
  ];

  test('signs nobody in, without a cookie', async () => {
    const { id, email } = await account();
    for (const from of other) {
      const someone = visitor();
      someone.from = from;
      expect([from, await problemOf(await someone.signIn(email))]).toEqual([from, '403 cross_site_request']);
      const withKey = await someone.send('POST', '/api/v1/session', { email, password }, { authorization: 'Bearer x' });
      expect(await problemOf(withKey)).toBe('403 cross_site_request');
    }
    expect(await sessionsOf(id)).toEqual([]);
  });

  test('signs nobody in, with a cookie, and the session there is goes on', async () => {
    const { visitor: someone } = await signedIn();
    const { id, email } = await account();
    const own = someone.from;
    for (const from of other) {
      someone.from = from;
      expect([from, await problemOf(await someone.signIn(email))]).toEqual([from, '403 cross_site_request']);
    }
    someone.from = own;
    expect([await someone.status(), await sessionsOf(id)]).toEqual([200, []]);
  });

  test('and one of the panel itself is let through without Sec-Fetch-Site too', async () => {
    const { email } = await account();
    const someone = visitor();
    someone.from = { origin: baseUrl };
    expect((await someone.signIn(email)).status).toBe(200);
  });
});

test('a body that lacks something or has too much is refused by the names of the fields', async () => {
  const send = async (body: unknown) => {
    const response = await visitor().send('POST', '/api/v1/session', body);
    const { errors } = problem.parse(await response.json());
    return [response.status, ...(errors ?? []).map(({ field, code }) => `${field} ${code}`)];
  };
  expect(await send({})).toEqual([422, 'email required', 'password required']);
  expect(await send({ email: '  ', password: 1 })).toEqual([422, 'email too_small', 'password invalid_type']);
  expect(await send({ email: 'x'.repeat(256), password: '', remember: 'yes', code: '1' })).toEqual([
    422,
    'email too_large',
    'remember invalid_type',
    'code unknown_field',
  ]);
});

test('without Redis nobody signs in, and whoever is signed in goes on', async () => {
  const { visitor: someone, email, id } = await signedIn();
  const without = new Visitor(start({}, 'without Redis').app);
  const refused = await without.signIn(email);
  expect(refused.headers.get('retry-after')).toBe('5');
  expect(await problemOf(refused)).toBe('503 unavailable');
  expect(await sessionsOf(id)).toHaveLength(1);
  without.cookie = someone.cookie;
  expect(await without.status()).toBe(200);
});

test('without the database it is a 503 for everybody, and no try is counted', async () => {
  const { email } = await account();
  const { visitor: someone } = await signedIn();
  // the same panel, whose database does not answer
  const away = new Visitor(start({ database: {} }).app);
  for (let i = 0; i < 7; i++) expect(await problemOf(await away.signIn(email))).toBe('503 unavailable');
  away.cookie = someone.cookie;
  expect(await problemOf(await away.send('GET', '/api/v1/session'))).toBe('503 unavailable');
  expect(await problemOf(await away.send('DELETE', '/api/v1/session'))).toBe('503 unavailable');
  expect((await new Visitor(app, away.address).signIn(email)).status).toBe(200);
});
