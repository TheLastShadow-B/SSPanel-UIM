import { argon2, createHash, randomBytes } from 'node:crypto';
import { promisify } from 'node:util';
import type { Database } from '@panel/db';
import type { Account, Stage } from './flow.ts';

/** Mixed into the passwords of the made-up accounts. */
export const salt = 'the salt of the flows';

/** As the old panel stores it with PANEL_PASSWORD_METHOD=sha256: quick to check, unlike the usual kinds. */
const quick = (password: string): string =>
  createHash('sha256')
    .update(password + salt)
    .digest('hex');

const hash = promisify(argon2);
const memory = 65_536;

/** How often argon2 has to go over its memory to take about a second on this machine. The panel accepts 16 at most. */
async function passesOfASecond(): Promise<number> {
  const begin = performance.now();
  await hash('argon2id', { message: 'x', nonce: randomBytes(16), memory, passes: 4, parallelism: 1, tagLength: 32 });
  return Math.min(16, Math.max(1, Math.round(4000 / (performance.now() - begin))));
}
let passes: Promise<number> | undefined;

/** As argon2id, with the memory that PHP takes. It is made in a thread, so the other flows do not stand still. */
async function slow(password: string): Promise<string> {
  passes ??= passesOfASecond();
  const given = {
    message: password,
    nonce: randomBytes(16),
    memory,
    passes: await passes,
    parallelism: 1,
    tagLength: 32,
  };
  const text = (bytes: Buffer): string => bytes.toString('base64').replaceAll('=', '');
  return `$argon2id$v=19$m=${memory},t=${given.passes},p=1$${text(given.nonce)}$${text(await hash('argon2id', given))}`;
}

/** Adds an account to the database, as the old panel would have written it. */
export async function addAccount(
  database: Database,
  password: string,
  more: NonNullable<Parameters<Stage['account']>[0]> = {},
): Promise<Account> {
  const mark = randomBytes(5).toString('hex');
  const name = `示例用户 ${mark}`;
  const email = `${mark}@example.com`;
  const { insertId } = await database
    .unit()
    .insertInto('user')
    .values({
      user_name: name,
      email,
      pass: more.slow ? await slow(password) : quick(password),
      passwd: mark,
      uuid: crypto.randomUUID(),
      port: 1024,
      api_token: mark,
      is_admin: more.operator ? 1 : 0,
      is_banned: more.banned === undefined ? 0 : 1,
      banned_reason: more.banned ?? '',
    })
    .executeTakeFirstOrThrow();
  const id = Number(insertId);
  if (more.secondStep) {
    const device = { userid: id, type: 'totp', body: '{}', created_at: '2026-01-01 00:00:00' };
    await database.unit().insertInto('mfa_devices').values(device).execute();
  }
  return { id, name, email, password };
}
