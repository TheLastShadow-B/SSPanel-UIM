import { isIPv4, isIPv6 } from 'node:net';
import { PhpMap, phpTime, toPhpInt, type PhpValue } from '@panel/legacy';
import { field, reportOf } from './reports.ts';

/** The address as the table has it, where an IPv4 address is written as an IPv6 one. Anything else is not counted. */
export function storedAddress(ip: PhpValue): string | undefined {
  // PHP makes a text of everything but an object, and none of those texts is an address
  if (ip instanceof PhpMap) throw new TypeError('an address is an object');
  if (typeof ip !== 'string') return undefined;
  if (isIPv4(ip)) return `::ffff:${ip}`;
  // isIPv6() also takes one with the name of an interface behind it, such as fe80::1%eth0
  return isIPv6(ip) && !ip.includes('%') ? ip : undefined;
}

/**
 * POST /mod_mu/users/aliveip: from which addresses customers are connected. The limit of devices counts them. One that
 * is known already keeps its first time.
 */
export const aliveIp = reportOf(async ({ entries, nodeId, call: { db, services } }) => {
  const now = phpTime(services.clock.now());
  // Each by itself, and not in one transaction: writing one twice does no harm when the node sends a report again, and
  // reports that hold many of these rows block each other. Not in one statement either, because then the rows that are
  // new would get other numbers.
  for (const entry of entries) {
    const ip = storedAddress(field(entry, 'ip'));
    if (ip === undefined) continue;
    const user_id = toPhpInt(field(entry, 'user_id'));
    await db
      .insertInto('online_log')
      .values({ user_id, ip, node_id: nodeId, first_time: now, last_time: now })
      .onDuplicateKeyUpdate({ last_time: now })
      .execute();
  }
});
