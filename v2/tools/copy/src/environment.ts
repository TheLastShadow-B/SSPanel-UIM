import type { DatabaseOptions } from '@panel/db/tools';

export function need(key: string): string {
  const value = process.env[key];
  if (!value) throw new Error(`${key} is not set: this is started by v2/tools/copy/copy.sh`);
  return value;
}

/** A database on the server that the slot uses. */
export const databaseOf = (name: string): DatabaseOptions => ({
  server: { host: need('PANEL_DB_HOST'), port: Number(need('PANEL_DB_PORT')) },
  user: need('PANEL_DB_USER'),
  password: need('PANEL_DB_PASSWORD'),
  name,
});
