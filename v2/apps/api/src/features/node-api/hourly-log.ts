import { sql, type Unit } from '@panel/db';
import {
  decodePhpJson,
  phpDateTime,
  phpHour,
  PhpMap,
  phpMap,
  phpSum,
  toPhpJson,
  toPhpNumber,
  type PhpValue,
} from '@panel/legacy';
import { z } from 'zod';
import { int64 } from './node.ts';
import { batches } from './reports.ts';

const newDay = `[${Array(24).fill(0).join(',')}]`;

/** What nearly every day looks like: a list of whole numbers from 0 on, without a space. */
const usualDay = /^\[(?:0|[1-9][0-9]{0,17})(?:,(?:0|[1-9][0-9]{0,17}))*\]$/;

const isArray = (value: PhpValue): value is PhpMap | readonly PhpValue[] =>
  value instanceof PhpMap || Array.isArray(value);
const entriesOf = (value: PhpMap | readonly PhpValue[]) =>
  value instanceof PhpMap ? [...value] : value.map((item, at) => [at, item] as const);

/**
 * The hours of a day, as JSON, with so many bytes more in this one. Without a text the day begins with 24 zeros. A text
 * with fewer hours gets the one that is missing, and one that holds nothing begins with this hour alone. Throws when
 * the text holds something else or cannot be read, and when the hour becomes a number that cannot be written.
 */
export function withHour(usage: string | undefined, hour: number, bytes: bigint): string {
  const text = usage ?? newDay;
  const numbers = usualDay.test(text) ? text.slice(1, -1).split(',') : [];
  const number = numbers[hour];
  if (number !== undefined) {
    // the same as below, where reading and writing all of it would be a quarter of the work for a report
    return `[${numbers.with(hour, toPhpJson(phpSum(BigInt(number), bytes))).join(',')}]`;
  }

  const read = decodePhpJson(text);
  const day = read === null || read === false ? [] : read;
  if (!isArray(day)) throw new TypeError('the log of a day is no list of hours');
  const hours = phpMap(entriesOf(day));
  const before = hours.get(hour) ?? 0;
  if (isArray(before)) throw new TypeError('an hour in the log of a day is a list');
  return toPhpJson(hours.set(hour, phpSum(toPhpNumber(before), bytes)));
}

const row = z.object({ id: int64, user_id: int64, usage: z.string() });

interface Day {
  /** Undefined until it is written for the first time. */
  readonly id: bigint | undefined;
  readonly usage: string;
}

const atOnce = 500;

/** How much each customer used in each hour of today. A day is one row for each customer, and the first one counts. */
export class HourlyLog {
  readonly #date: string;
  readonly #hour: number;
  readonly #days: Map<bigint, Day>;
  readonly #changed = new Set<bigint>();

  private constructor(date: string, hour: number, days: Map<bigint, Day>) {
    this.#date = date;
    this.#hour = hour;
    this.#days = days;
  }

  /**
   * Call it after the customers are locked, because a row that is not there yet cannot be. Traffic without a customer
   * has no such lock: two reports at once can make two rows of it, and both of them count in the sum of the day.
   */
  static async lock(trx: Unit, customers: readonly bigint[], now: Date, zone: string): Promise<HourlyLog> {
    const date = phpDateTime(now, zone).slice(0, 10);
    const days = new Map<bigint, Day>();
    for (const piece of batches([...new Set(customers)], atOnce)) {
      const first = await trx
        .selectFrom('hourly_usage')
        .select((table) => table.fn.min('id').as('id'))
        .where('date', '=', date)
        .where('user_id', 'in', piece.map(String))
        .groupBy('user_id')
        .execute();
      if (first.length === 0) continue;
      // the index for the same reason as for the customers
      const found = await sql`
        SELECT id, user_id, \`usage\` FROM hourly_usage FORCE INDEX (PRIMARY)
        WHERE id IN (${sql.join(first.map(({ id }) => id))}) ORDER BY id FOR UPDATE
      `.execute(trx);
      for (const { id, user_id, usage } of found.rows.map((one) => row.parse(one))) days.set(user_id, { id, usage });
    }
    return new HourlyLog(date, Number(phpHour(now, zone)), days);
  }

  /** Says whether the day could take the bytes. One that is damaged stays exactly as it is. */
  add(customer: bigint, bytes: bigint): boolean {
    const day = this.#days.get(customer);
    let usage: string;
    try {
      usage = withHour(day?.usage, this.#hour, bytes);
    } catch {
      // no more than a calculation with this one text, so whatever goes wrong in it is wrong with the text
      return false;
    }
    this.#days.set(customer, { id: day?.id, usage });
    this.#changed.add(customer);
    return true;
  }

  async save(trx: Unit): Promise<void> {
    const changed = [...this.#changed].flatMap((user_id) => {
      const day = this.#days.get(user_id);
      return day ? [{ user_id, ...day }] : [];
    });
    const known = changed.flatMap(({ id, usage }) => (id === undefined ? [] : [{ id: String(id), usage }]));
    for (const piece of batches(known, atOnce)) {
      await sql`
        UPDATE JSON_TABLE(${JSON.stringify(piece)}, '$[*]' COLUMNS (
          id BIGINT UNSIGNED PATH '$.id',
          hours LONGTEXT PATH '$.usage'
        )) AS report
        STRAIGHT_JOIN hourly_usage FORCE INDEX (PRIMARY) ON hourly_usage.id = report.id
        SET hourly_usage.usage = report.hours
      `.execute(trx);
    }
    // in the order of the report, so that they get their numbers in it
    const added = changed.filter(({ id }) => id === undefined);
    for (const piece of batches(added, atOnce)) {
      await trx
        .insertInto('hourly_usage')
        .values(piece.map(({ user_id, usage }) => ({ user_id, date: this.#date, usage })))
        .execute();
    }
  }
}
