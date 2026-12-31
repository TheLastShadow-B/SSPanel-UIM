import { install } from '../lib/install.ts';

/** Loaded after the packages are there: these use them. */
const commands: Readonly<Record<string, () => Promise<(args: readonly string[]) => Promise<number>>>> = {
  status: async () => (await import('./db/migrations.ts')).status,
  migrate: async () => (await import('./db/migrations.ts')).migrate,
  load: async () => (await import('./db/load.ts')).load,
  types: async () => (await import('./db/types.ts')).types,
  baseline: async () => (await import('./db/baseline.ts')).baseline,
};

const usage = `Usage: panel db <command>

  status                          where the database stands: the old panel's version and the migrations
  migrate                         apply the migrations that it does not have yet
  load <file> --into <database>   replace the rows of the tables that a dataset names; the name guards against a slip
  types                           write the table types anew, to v2/.out/database/tables.ts
  baseline [<old session>]        compare a database that the old migrations built with the baseline, and write the
                                  baseline anew, to v2/.out/database/ (v2/tools/reference/check-schema.sh does this)

status, migrate and load work on the database that PANEL_DB_* name; see v2/docs/configuration.md.`;

/** `panel db <command>`. Returns the exit code: 0 done, 1 refused or different, 2 not a command. */
export async function db([name = '', ...args]: readonly string[]): Promise<number> {
  const command = Object.hasOwn(commands, name) ? commands[name] : undefined;
  if (!command) {
    console.error(usage);
    return 2;
  }
  if (!(await install())) return 2;
  const { DatabaseError, DatasetError, MigrationError } = await import('@panel/db/tools');
  const { SettingsError } = await import('./db/settings.ts');
  try {
    return await (
      await command()
    )(args);
  } catch (error) {
    const expected = [DatabaseError, DatasetError, MigrationError, SettingsError].some((kind) => error instanceof kind);
    if (!expected || !(error instanceof Error)) throw error;
    console.error(`panel: ${error.message}`);
    return 1;
  }
}
