import { createHash } from 'node:crypto';
import { sql, transaction, type RawBuilder, type Unit } from '@panel/db';
import { fromPhpJson, phpArray, PhpMap, phpTime, type PhpValue } from '@panel/legacy';
import { done, refused } from './answer.ts';
import type { NodeCall, NodeRoute } from './mount.ts';
import { forNode, type NodeRow } from './node.ts';
import { isSameReport, NobodyWaits, reportLine, type Booking } from './report-line.ts';

/** What a report is about, for whoever books it. */
export interface Report extends Booking {
  readonly node: NodeRow;
  /**
   * The id of the node for a row that names it, as the text that was sent. The database finds node 1 for `1abc` as
   * well, but does not write such a text into a number, and the report fails.
   */
  readonly nodeId: RawBuilder<number>;
  readonly entries: readonly PhpValue[];
  /** SHA-256 of the bytes that were sent. */
  readonly hash: string;
  readonly call: NodeCall;
}

const isList = (value: PhpValue | undefined): value is readonly PhpValue[] => Array.isArray(value);

/** What an entry says under this name. One that is no object, or that does not have it, says null. */
export const field = (entry: PhpValue, name: string): PhpValue =>
  (entry instanceof PhpMap ? entry.get(name) : undefined) ?? null;

/**
 * A report of a node: a list under `data`. The list is looked at before the node is. `book` writes down what it says.
 * When it throws, the node gets an error and sends the same again. It can also send the same again although it was
 * booked, so this is only for what does no harm twice; for everything else there is `reportThatCounts`.
 */
export const reportOf =
  (book: (report: Report) => Promise<void>): NodeRoute['handle'] =>
  async (call) => {
    const { query, request, services } = call;
    const arrived = services.clock.now();
    const id = query.get('node_id');
    const body = await call.body();
    const hash = createHash('sha256').update(body).digest('hex');
    const name = JSON.stringify([new URL(request.url).pathname, String(id), hash]);
    return reportLine(services).take(name, { arrived, request }, async (booking) => {
      const report = fromPhpJson(body, { objects: true });
      const entries = report instanceof PhpMap ? report.get('data') : undefined;
      if (!isList(entries)) return refused('Invalid data.');
      return forNode(call.db, id, async (node) => {
        await book({ ...booking, node, nodeId: sql<number>`${id === phpArray ? null : id}`, entries, hash, call });
        return done('ok');
      });
    });
  };

/**
 * Locks the row that says which report of this kind the node sent last. The same report can come to several programs at
 * the same moment, and the next one waits here until it is known what came of the first.
 */
async function lastReport(trx: Unit, node: string, kind: string): Promise<{ hash: string; arrived: Date }> {
  // a row that is not there cannot be locked
  await trx
    .insertInto('node_report')
    .values({ node_id: node, kind, body_hash: '', arrived_at: 0 })
    .onDuplicateKeyUpdate({ kind })
    .execute();
  const last = await trx
    .selectFrom('node_report')
    .select(['body_hash', 'arrived_at'])
    .where('node_id', '=', node)
    .where('kind', '=', kind)
    .forUpdate()
    .executeTakeFirstOrThrow();
  return { hash: last.body_hash, arrived: new Date(last.arrived_at * 1000) };
}

/**
 * A report that must not count twice, such as one of traffic, which a customer pays for. `book` writes down what it
 * says, in a transaction with the note that this report was booked: both are there or none. The report that comes again
 * is answered like the first one and changes nothing.
 *
 * The note is locked before anything else. `book` may run again after a deadlock. When it returns an error, what it
 * has written is kept, but the node hears that it failed, and the same report counts when it comes again.
 *
 * When nobody waits for the answer at the end, nothing is kept. The node would not learn that it was booked, and after
 * its last try it puts the same into the report of the next minute, which has other bytes.
 */
export const reportThatCounts = (
  kind: 'traffic' | 'detectlog',
  book: (trx: Unit, report: Report) => Promise<Error | undefined>,
) =>
  reportOf(async (report) => {
    const failure = await transaction(
      report.call.db,
      async (trx) => {
        const { node, hash, arrived } = report;
        const last = await lastReport(trx, node.id, kind);
        if (last.hash === hash && isSameReport(last.arrived, arrived)) return undefined;
        const failure = await book(trx, report);
        if (!failure) {
          await trx
            .updateTable('node_report')
            .set({ body_hash: hash, arrived_at: phpTime(arrived) })
            .where('node_id', '=', node.id)
            .where('kind', '=', kind)
            .execute();
        }
        if (!report.isAwaited()) throw new NobodyWaits();
        return failure;
      },
      { retryDeadlocks: 3 },
    );
    if (failure) throw failure;
  });

/** Statements of a size that the database takes, whatever the size of a report. */
export function* batches<T>(list: readonly T[], size: number): Generator<readonly T[]> {
  for (let from = 0; from < list.length; from += size) yield list.slice(from, from + size);
}
