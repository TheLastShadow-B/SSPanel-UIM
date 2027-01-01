import { sql, type Unit } from '@panel/db';
import { isTrue, numberText, PhpFloat, type PhpValue } from '@panel/legacy';
import { z } from 'zod';
import { int64 } from './node.ts';
import { batches } from './reports.ts';
import type { Reason } from './set-aside.ts';
import { withTraffic, type Counters, type Traffic } from './traffic-sums.ts';

const row = z.object({ id: int64, u: int64, d: int64, transfer_total: int64, transfer_today: int64 });

/** With more, MariaDB makes a table of the list and reads all customers instead. */
const atOnce = 500;

const wholeId = /^[1-9][0-9]{0,18}$/;

/** What the database is asked for when a report names a customer this way. A list or an object names nobody. */
function idText(customer: PhpValue): string | undefined {
  if (customer === true) return '1';
  if (typeof customer === 'string') return customer;
  const isNumber = typeof customer === 'number' || typeof customer === 'bigint' || customer instanceof PhpFloat;
  return isNumber ? numberText(customer) : undefined;
}

/** The rows of the customers whom a report names. They are locked, so that two reports at the same moment both count. */
export class CustomerCounters {
  /** The id for each way in which the report writes one. */
  readonly #ids: ReadonlyMap<string, bigint>;
  readonly #rows: Map<bigint, Counters>;
  readonly #changed = new Set<bigint>();

  private constructor(ids: ReadonlyMap<string, bigint>, rows: Map<bigint, Counters>) {
    this.#ids = ids;
    this.#rows = rows;
  }

  static async lock(trx: Unit, customers: readonly PhpValue[]): Promise<CustomerCounters> {
    const ids = new Map<string, bigint>();
    for (const text of new Set(customers.filter(isTrue).map(idText))) {
      if (text === undefined) continue;
      if (wholeId.test(text)) {
        ids.set(text, BigInt(text));
        continue;
      }
      // The database decides whom `2abc` or `2.0` means, as for the old panel. No node writes an id like that.
      const found = await trx.selectFrom('user').select('id').where('id', '=', text).executeTakeFirst();
      if (found) ids.set(text, BigInt(found.id));
    }

    const rows = new Map<bigint, Counters>();
    // everybody who locks several customers does it in this order, or they would wait for each other
    const sorted = [...new Set(ids.values())].sort((a, b) => (a < b ? -1 : 1));
    for (const piece of batches(sorted, atOnce)) {
      // with few customers MariaDB would rather read all of them, and wait for those whom the report does not name
      const found = await sql`
        SELECT id, u, d, transfer_total, transfer_today FROM user FORCE INDEX (PRIMARY)
        WHERE id IN (${sql.join(piece.map(String))}) ORDER BY id FOR UPDATE
      `.execute(trx);
      for (const { id, ...counters } of found.rows.map((one) => row.parse(one))) rows.set(id, counters);
    }
    return new CustomerCounters(ids, rows);
  }

  /** Bills the customer, or says why that is not possible. Then the row stays as it was. */
  add(customer: PhpValue, traffic: Traffic, rate: number): Reason | undefined {
    const text = idText(customer);
    const id = text === undefined ? undefined : this.#ids.get(text);
    const before = id === undefined ? undefined : this.#rows.get(id);
    if (id === undefined || !before) return 'customer-unknown';
    const after = withTraffic(before, traffic, rate);
    if (!after) return 'amount-out-of-range';
    this.#rows.set(id, after);
    this.#changed.add(id);
    return undefined;
  }

  async save(trx: Unit, seconds: number): Promise<void> {
    const rows = [...this.#changed].map((id) => ({ id, ...this.#rows.get(id) }));
    for (const piece of batches(rows, atOnce)) {
      // numbers as text, because JSON has no whole numbers of 64 bits; the columns read them exactly
      const json = JSON.stringify(piece, (_, value: unknown) => (typeof value === 'bigint' ? String(value) : value));
      await sql`
        UPDATE JSON_TABLE(${json}, '$[*]' COLUMNS (
          id BIGINT UNSIGNED PATH '$.id',
          u BIGINT UNSIGNED PATH '$.u',
          d BIGINT UNSIGNED PATH '$.d',
          transfer_total BIGINT UNSIGNED PATH '$.transfer_total',
          transfer_today BIGINT UNSIGNED PATH '$.transfer_today'
        )) AS report
        STRAIGHT_JOIN user FORCE INDEX (PRIMARY) ON user.id = report.id
        SET user.u = report.u, user.d = report.d, user.transfer_total = report.transfer_total,
          user.transfer_today = report.transfer_today, user.last_use_time = ${seconds}
      `.execute(trx);
    }
  }
}
