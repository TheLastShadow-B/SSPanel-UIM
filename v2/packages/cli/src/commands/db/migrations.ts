import { migrate as apply, migrationStatus, readMigrations } from '@panel/db/tools';
import { databaseSettings } from './settings.ts';

export async function status(): Promise<number> {
  const found = await migrationStatus(databaseSettings(), readMigrations());
  console.log(`old panel's version   ${found.oldVersion ?? 'none'}`);
  for (const { name, state } of found.migrations) console.log(`${state.padEnd(21)} ${name}`);
  if (found.migrations.length === 0) console.log('migrations            there are none yet');
  for (const problem of found.problems) console.log(`problem               ${problem}`);
  return found.problems.length === 0 ? 0 : 1;
}

export async function migrate(): Promise<number> {
  const applied = await apply(databaseSettings(), {
    files: readMigrations(),
    report: (line) => {
      console.log(line);
    },
  });
  console.log(applied.length === 0 ? 'nothing to do' : `${applied.length} applied`);
  return 0;
}
