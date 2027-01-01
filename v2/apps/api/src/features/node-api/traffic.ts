import { readSettings, type Unit } from '@panel/db';
import { isTrue, phpSum, phpTime, toPhpInt, toPhpNumber, type PhpNumber, type PhpValue } from '@panel/legacy';
import { z } from 'zod';
import { CustomerCounters } from './customer-counters.ts';
import { HourlyLog } from './hourly-log.ts';
import { int64 } from './node.ts';
import { rateOf } from './node-rate.ts';
import { field, reportThatCounts } from './reports.ts';
import { SetAside } from './set-aside.ts';
import { withReport, type Traffic } from './traffic-sums.ts';

/** The bytes that an entry names. Undefined when one of the two is nothing that PHP calculates with. */
function trafficOf(entry: PhpValue): Traffic | undefined {
  try {
    return { u: toPhpNumber(field(entry, 'u')), d: toPhpNumber(field(entry, 'd')) };
  } catch (error) {
    if (error instanceof TypeError) return undefined;
    throw error;
  }
}

const bandwidth = z.object({ node_bandwidth: int64 });

/** What went through the node, and how many customers used it. Says whether the node's total could take the sum. */
async function bookNode(trx: Unit, id: string, sum: PhpNumber, online: number): Promise<boolean> {
  const found = await trx
    .selectFrom('node')
    .select('node_bandwidth')
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst();
  // removed while it reported: its customers have used the traffic all the same
  if (!found) return true;
  const total = withReport(bandwidth.parse(found).node_bandwidth, sum);
  await trx
    .updateTable('node')
    .set({ ...(total !== undefined && { node_bandwidth: total }), online_user: online })
    .where('id', '=', id)
    .execute();
  return total !== undefined;
}

/**
 * POST /mod_mu/users/traffic: how much each customer sent and received since the last report.
 *
 * Each entry stands for itself. One that cannot be booked is set aside, everybody else is billed, and the node hears
 * that it worked: it would send the same again otherwise, and nobody on it would ever be billed. Whether an entry can
 * be booked is decided by its values before anything is written. An error of the database is never the fault of an
 * entry, and the whole report fails with it.
 */
export const traffic = reportThatCounts('traffic', async (trx, { node, entries, arrived, call }) => {
  const { timeZone } = call.services.config;
  const rate = rateOf(node, arrived, timeZone);
  const isLogged = (await readSettings(trx, ['traffic_log'])).yesOrNo('traffic_log', false);
  const customers = await CustomerCounters.lock(
    trx,
    entries.map((entry) => field(entry, 'user_id')),
  );

  const aside = new SetAside();
  const booked: { readonly entry: PhpValue; readonly customer: bigint; readonly bytes: bigint }[] = [];
  let sum: PhpNumber = 0;
  for (const entry of entries) {
    const traffic = trafficOf(entry);
    if (!traffic) {
      aside.add(entry, 'amount-unreadable');
      continue;
    }
    const bytes = phpSum(traffic.u, traffic.d);
    // it went through the node, whoever it was
    sum = phpSum(sum, bytes);
    const customer = field(entry, 'user_id');
    const isNamed = isTrue(customer);
    const reason = isNamed ? customers.add(customer, traffic, rate) : 'customer-unknown';
    if (reason) aside.add(entry, reason);
    // what names nobody at all has always had a day of its own in the log of the hours, under the number 0
    if (!reason || !isNamed) booked.push({ entry, customer: toPhpInt(customer), bytes: toPhpInt(bytes) });
  }
  await customers.save(trx, phpTime(arrived));

  if (isLogged) {
    const log = await HourlyLog.lock(
      trx,
      booked.map(({ customer }) => customer),
      arrived,
      timeZone,
    );
    for (const { entry, customer, bytes } of booked) {
      if (!log.add(customer, bytes) && customer !== 0n) aside.add(entry, 'day-damaged');
    }
    await log.save(trx);
  }

  // The column has always been one less than there are entries. Without any entry that does not fit, and it fails.
  if (!(await bookNode(trx, node.id, sum, entries.length - 1))) aside.nodeIsFull();
  return () => {
    aside.write(call.log, node.id);
  };
});
