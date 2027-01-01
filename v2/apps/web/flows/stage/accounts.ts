import { createHash, randomBytes } from 'node:crypto';
import type { Database } from '@panel/db';
import type { Account, Stage } from './flow.ts';

/** Mixed into the passwords of the made-up accounts. */
export const salt = 'the salt of the flows';

/** As the old panel stores it with PANEL_PASSWORD_METHOD=sha256: quick to check, unlike the usual kinds. */
const quick = (password: string): string =>
  createHash('sha256')
    .update(password + salt)
    .digest('hex');

/** Adds an account to the database, as the old panel would have written it. */
export async function addAccount(
  database: Database,
  password: string,
  more: NonNullable<Parameters<Stage['account']>[0]> = {},
): Promise<Account> {
  const mark = randomBytes(5).toString('hex');
  const name = `${more.name ?? '示例用户'} ${mark}`;
  const email = `${mark}@example.com`;
  const { insertId } = await database
    .unit()
    .insertInto('user')
    .values({
      user_name: name,
      email,
      pass: quick(password),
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
