import { readSettings, transaction, type Unit } from '@panel/db';
import { isTrue, phpSum, phpTime, toPhpInt, toPhpNumber, type PhpNumber } from '@panel/legacy';
import { z } from 'zod';
import { CustomerCounters } from './customer-counters.ts';
import { HourlyLog } from './hourly-log.ts';
import { int64 } from './node.ts';
import { rateOf } from './node-rate.ts';
import { field, reportOf } from './reports.ts';
import { withReport } from './traffic-sums.ts';

/**
 * A report can name a customer who is not there, or not any more. What happens then is decided here and nowhere else:
 *
 * - `leave out`: everybody else is booked, and the node hears that it worked.
 * - `keep what came before`: whoever stands before that customer is booked, and the node hears that it failed. It sends
 *   the same again, and they are booked twice.
 * - `book nothing`: nobody is booked, and the node hears that it failed.
 */
export type UnknownCustomer = 'leave out' | 'keep what came before' | 'book nothing';
const unknownCustomer: UnknownCustomer = 'book nothing';

const bandwidth = z.object({ node_bandwidth: int64 });

/** What went through the node, and how many customers used it. */
async function bookNode(trx: Unit, id: string, sum: PhpNumber, online: number): Promise<void> {
  const node = bandwidth.parse(
    await trx.selectFrom('node').select('node_bandwidth').where('id', '=', id).forUpdate().executeTakeFirst(),
  );
  await trx
    .updateTable('node')
    .set({ node_bandwidth: withReport(node.node_bandwidth, sum), online_user: online })
    .where('id', '=', id)
    .execute();
}

/** POST /mod_mu/users/traffic: how much each customer sent and received since the last report. */
export const trafficReport = (whenUnknown: UnknownCustomer) =>
  reportOf(async ({ node, entries, call: { db, services } }) => {
    const now = services.clock.now();
    const { timeZone } = services.config;
    const rate = await rateOf(db, node.id, now, timeZone);
    const isLogged = (await readSettings(db, ['traffic_log'])).yesOrNo('traffic_log', false);

    // everything or nothing, also when the database goes away in the middle: the node sends the same again
    const failure = await transaction(
      db,
      async (trx) => {
        const names = entries.map((entry) => field(entry, 'user_id'));
        const customers = await CustomerCounters.lock(trx, names);
        const log = isLogged ? await HourlyLog.lock(trx, names.map(toPhpInt), now, timeZone) : undefined;
        const save = async (): Promise<void> => {
          await customers.save(trx, phpTime(now));
          await log?.save(trx);
        };

        let sum: PhpNumber = 0;
        for (const entry of entries) {
          const customer = field(entry, 'user_id');
          const traffic = { u: toPhpNumber(field(entry, 'u')), d: toPhpNumber(field(entry, 'd')) };
          const bytes = phpSum(traffic.u, traffic.d);
          // without a customer it still went through the node
          if (isTrue(customer) && !customers.add(customer, traffic, rate)) {
            const error = new Error('a report of traffic names a customer who is not there');
            if (whenUnknown === 'book nothing') throw error;
            if (whenUnknown === 'keep what came before') {
              await save();
              return error;
            }
          } else {
            log?.add(toPhpInt(customer), toPhpInt(bytes));
          }
          sum = phpSum(sum, bytes);
        }
        await save();
        // The column has always been one less than there are entries. Without any entry that does not fit, and it fails.
        await bookNode(trx, node.id, sum, entries.length - 1);
        return undefined;
      },
      { retryDeadlocks: 3 },
    );
    if (failure) throw failure;
  });

export const traffic = trafficReport(unknownCustomer);
