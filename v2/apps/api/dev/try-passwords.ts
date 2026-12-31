/**
 * Tries passwords against stored hashes, for `panel check sign-in`: node apps/api/dev/try-passwords.ts <hashes.txt>
 *
 * The first line of the file is about the file. Each further one is JSON with a hash, a salt, and passwords that are
 * right or wrong. Prints one JSON list with an entry for each of them: what came out for every password, in order.
 */
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { checkPassword } from '../src/passwords/password.ts';

const line = z.object({ hash: z.string(), salt: z.string(), right: z.array(z.string()), wrong: z.array(z.string()) });
const [file = ''] = process.argv.slice(2);
const [, ...lines] = readFileSync(file, 'utf8').trim().split('\n');
const results = await Promise.all(
  lines.map(async (text) => {
    const { hash, salt, right, wrong } = line.parse(JSON.parse(text));
    const attempt = (passwords: readonly string[]) =>
      Promise.all(passwords.map((password) => checkPassword(password, hash, salt)));
    return { right: await attempt(right), wrong: await attempt(wrong) };
  }),
);
console.log(JSON.stringify(results));
