import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs, promisify } from 'node:util';
import { ClockError, readTime, setClock } from '@panel/api/dev/file-clock.ts';
import {
  baselineFiles,
  DatabaseError,
  DatasetError,
  inSession,
  loadDataset,
  migrate,
  MigrationError,
  parseDataset,
  readMigrations,
  type Dataset,
} from '@panel/db/tools';
import { copyDataset, copyMoment, withMailbox } from './dataset.ts';
import { databaseOf, need } from './environment.ts';

const v2 = resolve(import.meta.dirname, '../../..');

/** Something that the person at the keyboard can put right. */
class PrepareError extends Error {
  override readonly name = 'PrepareError';
}

function readDataset(file: string): Dataset {
  let content: unknown;
  try {
    content = JSON.parse(readFileSync(resolve(v2, '..', file), 'utf8'));
  } catch {
    throw new PrepareError(
      `the dataset cannot be read, or is not JSON: ${file} (a path from the root of the worktree)`,
    );
  }
  return parseDataset(content);
}

/**
 * Makes the copy's database anew: the old panel's tables, the data, and then the migrations, as they will meet a database
 * that is in use. The other way round, the data would wipe out what a migration adds to `config`.
 */
async function prepareDatabase(dataset: Dataset): Promise<string> {
  const options = databaseOf(need('PANEL_COPY_DATABASE'));
  const name = `\`${options.name}\``;
  await inSession(
    options,
    async (session) => {
      await session.run(`DROP DATABASE IF EXISTS ${name}`);
      await session.run(`CREATE DATABASE ${name} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    },
    { inside: false },
  );
  const files = baselineFiles();
  await inSession(
    options,
    async (session) => {
      await session.run(files['schema.sql']);
      await session.run(files['data.sql']);
    },
    { scripts: true },
  );
  const { rows } = await loadDataset(options, dataset);
  const applied = await migrate(options, { files: readMigrations() });
  return `${rows} rows, ${applied.length} migrations`;
}

async function buildWeb(app: string): Promise<string> {
  const tool = resolve(v2, 'apps/web/tools/build.ts');
  const folder = resolve(need('PANEL_COPY_DIR'), 'web', app);
  try {
    await promisify(execFile)(process.execPath, [tool, app, folder], { cwd: v2 });
  } catch (error) {
    const said = error instanceof Error && 'stderr' in error ? String(error.stderr) : String(error);
    throw new PrepareError(`the web app "${app}" does not build:\n${said.trim().slice(0, 2000)}`);
  }
  return 'built';
}

/**
 * Makes everything that a copy needs before its containers start: `--clock <time>`, `--data <file>`. Runs in a container
 * that v2/tools/copy/copy.sh starts, and returns the exit code.
 */
export async function prepare(args: readonly string[]): Promise<number> {
  const timed = async (what: string, work: Promise<string>): Promise<void> => {
    const start = performance.now();
    const result = await work;
    console.log(`${what.padEnd(10)} ${((performance.now() - start) / 1000).toFixed(1)} s  ${result}`);
  };
  try {
    const { values } = parseArgs({ args: [...args], options: { clock: { type: 'string' }, data: { type: 'string' } } });
    const clock = values.clock === undefined ? undefined : readTime(values.clock, need('PANEL_TIME_ZONE'));
    // the copy's own data belongs to a moment; when other data does is for the person who made it to say
    const start = clock ?? (values.data === undefined ? copyMoment() : new Date());
    const given = values.data === undefined ? copyDataset() : readDataset(values.data);
    const dataset = withMailbox(given, need('PANEL_COPY_MAIL_HOST'), 1025);
    setClock(resolve(need('PANEL_COPY_DIR'), 'clock/now'), start, { running: clock === undefined });
    await Promise.all([
      timed('customer', buildWeb('customer')),
      timed('admin', buildWeb('admin')),
      timed('database', prepareDatabase(dataset)),
    ]);
    return 0;
  } catch (error) {
    const expected = [PrepareError, ClockError, DatabaseError, DatasetError, MigrationError];
    if (!(error instanceof Error) || !expected.some((kind) => error instanceof kind)) throw error;
    console.error(`panel: ${error.message}`);
    return 1;
  }
}
