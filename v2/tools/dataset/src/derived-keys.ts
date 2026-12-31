import { createHash } from 'node:crypto';
import type { Dataset } from '@panel/db/tools';

/**
 * Every Shadowsocks 2022 key that a node or an app can get for a customer of this dataset. The old panel works them out
 * from the customer's node password, 16 bytes for aes-128 and 32 for the other methods, and no canary is left in them.
 * A test that looks for secrets in a log or an answer looks for these as well.
 */
export function derivedKeys({ tables }: Dataset): ReadonlySet<string> {
  const users = tables.find(({ table }) => table === 'user');
  const column = users?.columns.indexOf('passwd') ?? -1;
  return new Set(
    (users?.rows ?? []).flatMap((row) => {
      const hash = createHash('sha3-256')
        .update(row[column] ?? '')
        .digest('hex');
      return [16, 32].map((length) => Buffer.from(hash.slice(0, length)).toString('base64'));
    }),
  );
}
