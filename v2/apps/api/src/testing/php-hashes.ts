import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

const line = z.strictObject({
  form: z.string(),
  name: z.string(),
  salt: z.string(),
  hash: z.string(),
  right: z.array(z.string()),
  wrong: z.array(z.string()),
});

/** One password as the old panel stored it, and what its own code says about others. */
export type PhpHash = z.infer<typeof line>;

const file = resolve(import.meta.dirname, '../../../../packages/cli/src/checks/sign-in/hashes.txt');

/** The hashes that the old panel's code made; make-hashes.php, next to the file, says how. */
export function phpHashes(): readonly PhpHash[] {
  const [, ...lines] = readFileSync(file, 'utf8').trim().split('\n');
  return lines.map((text) => line.parse(JSON.parse(text)));
}
