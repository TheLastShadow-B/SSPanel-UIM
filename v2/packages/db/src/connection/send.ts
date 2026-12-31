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

/** Sends one statement. What comes back is a list of rows, or the driver's report about a change. */
export async function send(connection: Connection, sql: string, values: readonly unknown[] = []): Promise<unknown> {
  checkValues(values);
  try {
    return await new Promise((resolve, reject) => {
      connection.query(sql, [...values], (error, result) => {
        if (error) reject(error);
        else resolve(result);
      });
    });
  } catch (error) {
    // made here and not where the answer comes in, so that its stack shows who sent the statement
    throw DatabaseError.from(error);
  }
}
