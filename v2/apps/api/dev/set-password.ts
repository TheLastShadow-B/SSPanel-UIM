/**
 * Gives an account of the slot's local copy a password that you know:
 *
 *   v2/bin/panel run -- node v2/apps/api/dev/set-password.ts <email address> <password>
 *
 * It works on the copy's database and on no other. docs/sign-in.md says more.
 */
import { openDatabase } from '@panel/db';
import { storedPassword } from '../src/testing/stored.ts';

const [email = '', password = ''] = process.argv.slice(2);
const { PANEL_DB_HOST: host = '', PANEL_DB_USER: user = '', PANEL_DB_PASSWORD: secret = '' } = process.env;
const { PANEL_DB_PORT: port = '3306', PANEL_DB_PREFIX: prefix = '' } = process.env;

function fail(message: string): void {
  console.error(`set-password: ${message}`);
  process.exitCode = 1;
}

if (email === '' || password === '') {
  fail('give the email address of an account of the copy, and the new password');
} else if (host === '' || prefix === '') {
  fail('this runs in a slot: v2/bin/panel run -- node v2/apps/api/dev/set-password.ts <email address> <password>');
} else {
  const server = { host, port: Number(port) };
  const database = openDatabase({ server, name: `${prefix}copy`, user, password: secret });
  try {
    const db = database.unit();
    const account = await db
      .selectFrom('user')
      .select(['id', 'is_admin', 'is_banned'])
      .where('email', '=', email)
      .executeTakeFirst();
    if (!account) {
      fail('the copy has no account with this email address');
    } else {
      const pass = await storedPassword(password, 12);
      await db.updateTable('user').set({ pass }).where('id', '=', account.id).execute();
      const devices = await db
        .selectFrom('mfa_devices')
        .select('type')
        .where('userid', '=', Number(account.id))
        .execute();
      const remarks = [
        account.is_admin === 0 ? 'a customer' : 'an operator',
        ...(account.is_banned === 0 ? [] : ['banned']),
        ...(devices.some(({ type }) => type !== 'passkey') ? ['with a second step, so it cannot sign in yet'] : []),
      ];
      console.log(`account ${account.id} has the new password: ${remarks.join(', ')}`);
    }
  } catch (error) {
    fail(`${error instanceof Error ? error.message : 'unknown'}; is the copy running? \`panel up\` starts one`);
  } finally {
    await database.close();
  }
}
