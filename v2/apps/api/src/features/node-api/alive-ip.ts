import { isIPv4, isIPv6 } from 'node:net';
import { sql } from '@panel/db';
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
export const aliveIp = reportOf(async ({ entries, nodeId, arrived, call: { db } }) => {
  const now = phpTime(arrived);
  const rows = entries.flatMap((entry) => {
    const ip = storedAddress(field(entry, 'ip'));
    return ip === undefined ? [] : [{ user_id: String(toPhpInt(field(entry, 'user_id'))), ip }];
  });
  // One INSERT for each address, which the database repeats by itself: in one for all of them, the rows that are new
  // would get other numbers. Each takes effect at once and not in one transaction, because reports that hold many of
  // these rows block each other, and it does no harm when the node sends a report again and one is written twice.
  await sql`
    FOR report IN (
      SELECT user_id, ip FROM JSON_TABLE(${JSON.stringify(rows)}, '$[*]' COLUMNS (
        place FOR ORDINALITY,
        user_id VARCHAR(20) PATH '$.user_id',
        ip VARCHAR(45) PATH '$.ip'
      )) AS entry ORDER BY place
    ) DO
      INSERT INTO online_log (user_id, ip, node_id, first_time, last_time)
        VALUES (report.user_id, report.ip, ${nodeId}, ${now}, ${now})
        ON DUPLICATE KEY UPDATE last_time = ${now};
    END FOR
  `.execute(db);
});
