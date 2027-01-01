import type { Connection } from 'mysql2';
import { DatabaseError } from './errors.ts';

/**
 * Lets through only values whose text in the statement is beyond doubt. The driver would accept more: a
 * Date in the time zone of this program, an object as a list of assignments.
 */
export function checkValues(values: readonly unknown[]): void {
  for (const value of values) {
    if (value === null || typeof value === 'string' || typeof value === 'bigint' || typeof value === 'boolean')
      continue;
    if (typeof value === 'number' && Number.isFinite(value)) continue;
    if (Buffer.isBuffer(value)) continue;
    throw new DatabaseError(`a value of the type ${value instanceof Date ? 'Date' : typeof value} cannot be sent`);
  }
}

const late = Symbol('late');

/** Waits for something from the server, but no longer than that. What still comes later is thrown away. */
export async function inTime<T>(answer: Promise<T>, limitMs: number): Promise<T> {
  const limit = Promise.withResolvers<typeof late>();
  const timer = setTimeout(limit.resolve, limitMs, late);
  try {
    const first = await Promise.race([answer, limit.promise]);
    if (first === late) throw new DatabaseError('ENOANSWER');
    return first;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Sends one statement. What comes back is a list of rows, or the driver's report about a change. When there is no
 * answer in time, the connection must not be used any more. Without a limit it waits as long as it takes.
 */
export async function send(
  connection: Connection,
  sql: string,
  values: readonly unknown[] = [],
  limitMs?: number,
): Promise<unknown> {
  checkValues(values);
  try {
    const answer = new Promise((resolve, reject) => {
      connection.query(sql, [...values], (error, result) => {
        if (error) reject(error);
        else resolve(result);
      });
    });
    return await (limitMs === undefined ? answer : inTime(answer, limitMs));
  } catch (error) {
    // made here and not where the answer comes in, so that its stack shows who sent the statement
    throw DatabaseError.from(error);
  }
}
