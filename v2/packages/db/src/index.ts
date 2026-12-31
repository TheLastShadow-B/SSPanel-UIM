export { openDatabase, transaction, type Database, type TransactionOptions } from './connection/database.ts';
export { DatabaseError } from './connection/errors.ts';
export type { DatabaseOptions, ServerAddress } from './connection/options.ts';
export * from './schema/tables.ts';
