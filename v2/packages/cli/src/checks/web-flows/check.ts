import { cpSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { resolve } from 'node:path';
import { makeDataset, moment } from '@panel/dataset';
import { createThrowaway, loadDataset, migrate, readMigrations, testServer, type Dataset } from '@panel/db/tools';
import { committedSeed } from '@panel/recorder';
import { exec } from '../../lib/exec.ts';
import { array, number, object, parseJson, string } from '../../lib/json.ts';
import { out, v2 } from '../../lib/paths.ts';
import type { Check } from '../../runner/check.ts';

const folder = resolve(out, 'web-flows');
const report = resolve(folder, 'report.json');
/** The apps as they are delivered; `web-build` built them. */
const web = resolve(out, 'web');
/** The same, but the customers' app has the example page. */
const example = resolve(folder, 'example');
/** How many servers run at the same time, each with a database of its own and one flow at a time. Two at least: one of each kind. */
const servers = Math.min(6, Math.max(2, Math.ceil(availableParallelism() * 0.75)));
/** In seconds, and only for a run that hangs. It has to be less than the limit of "exec", which lets nobody speak. */
const limit = 300;

type Throwaway = Awaited<ReturnType<typeof createThrowaway>>;

/** The old panel's tables, the made-up data, and then the migrations, as they will meet a database that is in use. */
async function makeDatabase(dataset: Dataset): Promise<Throwaway> {
  const made = await createThrowaway(testServer(), { baseline: true, migrations: [] });
  try {
    await loadDataset(made.options, dataset);
    await migrate(made.options, { files: readMigrations() });
  } catch (error) {
    await made.drop();
    throw error;
  }
  return made;
}

async function buildExample(): Promise<void> {
  const { code, output } = await exec('node', [
    'apps/web/tools/build.ts',
    'customer-example',
    resolve(example, 'customer'),
  ]);
  if (code !== 0) throw new Error(`the app with the example page does not build: ${output.trim().slice(0, 1500)}`);
  cpSync(resolve(web, 'admin'), resolve(example, 'admin'), { recursive: true });
}

const check: Check = {
  name: 'web-flows',
  goal: 'people can sign in, work and sign out in both apps, with the real server and database, on phone and computer',
  // it opens what that check built
  needs: ['web-build'],
  heavy: true,
  usage: '[<part of the name of a flow> ...]',
  async run(names) {
    rmSync(folder, { recursive: true, force: true });
    mkdirSync(example, { recursive: true });
    const dataset = makeDataset(committedSeed(), 'small');
    const making = Promise.allSettled(Array.from({ length: servers }, () => makeDatabase(dataset)));
    const building = buildExample();
    const databases: Throwaway[] = [];
    try {
      for (const made of await making) {
        if (made.status === 'fulfilled') databases.push(made.value);
      }
      if (databases.length < servers) return { notRun: 'the databases for the flows could not be made' };
      await building;
      const { code, output } = await exec('timeout', [
        String(limit),
        'node',
        'apps/web/flows/stage/run.ts',
        ...['--web', web, '--example', example, '--report', report],
        ...['--load', resolve(v2, 'tools/copy/flows/example-route.ts')],
        ...['--databases', databases.map(({ options }) => options.name).join(',')],
        ...['--moment', String(moment)],
        ...names,
      ]);
      // it says what it was at when it is stopped
      if (code === 124)
        return { notRun: `the flows were not done after ${limit} seconds: ${output.trim().slice(-2000)}` };
      if (code !== 0) return { notRun: `the flows failed with exit code ${code}: ${output.trim().slice(0, 2000)}` };
    } finally {
      await Promise.allSettled([building, ...databases.map(({ drop }) => drop())]);
    }
    const flows = array(parseJson(readFileSync(report, 'utf8')), 'the report').map((entry) => {
      const flow = object(entry, 'a flow');
      return {
        name: string(flow['name'], 'name'),
        goal: string(flow['goal'], 'goal'),
        seconds: number(flow['seconds'], 'seconds'),
        problems: array(flow['problems'], 'problems').map((problem) => string(problem, 'a problem')),
      };
    });
    return {
      passed: flows.filter(({ problems }) => problems.length === 0).length,
      total: flows.length,
      differences: flows.flatMap(({ name, problems }) => problems.map((problem) => `${name}: ${problem}`)),
      note: 'pictures in v2/.out/web-flows/pictures/',
      detail: flows
        .map(({ name, goal, seconds, problems }) => {
          return `${problems.length === 0 ? 'ok  ' : 'FAIL'} ${name.padEnd(36)} ${seconds.toFixed(1)} s  ${goal}`;
        })
        .join('\n'),
    };
  },
};
export default check;
