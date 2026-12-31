import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { MigrationError, splitStatements, type Statement } from './statements.ts';

export interface MigrationFile {
  readonly number: number;
  /** The name of the file, such as 0001-add-passkeys.sql. */
  readonly name: string;
  readonly checksum: string;
  readonly statements: readonly Statement[];
}

export const migrationsFolder = resolve(import.meta.dirname, '../../migrations');

export const checksumOf = (text: string): string => createHash('sha256').update(text).digest('hex');

export function readMigration(name: string, text: string): MigrationFile {
  const number = /^(\d{4})-[a-z0-9-]+\.sql$/.exec(name)?.[1];
  if (number === undefined) throw new MigrationError(`${name}: a migration is named like 0001-add-passkeys.sql`);
  try {
    const statements = splitStatements(text);
    if (statements.length === 0) throw new MigrationError('it holds no statement');
    return { number: Number(number), name, checksum: checksumOf(text), statements };
  } catch (error) {
    if (error instanceof MigrationError) throw new MigrationError(`${name}: ${error.message}`);
    throw error;
  }
}

/** Every migration in a folder, in the order in which they are applied. */
export function readMigrations(folder = migrationsFolder): MigrationFile[] {
  const files = readdirSync(folder)
    .filter((name) => name.endsWith('.sql'))
    .sort()
    .map((name) => readMigration(name, readFileSync(resolve(folder, name), 'utf8')));
  files.forEach((file, i) => {
    const before = files[i - 1];
    if (before?.number === file.number)
      throw new MigrationError(`${before.name} and ${file.name} have the same number`);
  });
  return files;
}
