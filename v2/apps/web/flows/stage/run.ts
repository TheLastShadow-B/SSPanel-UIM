/**
 * Does what people do with the panel, in Chromium, with the real server and the real apps:
 *
 *   node apps/web/flows/stage/run.ts --web <folder of the built apps> --example <the same with the example page> \
 *     --load <what the server loads before it starts> --databases <name,name,…> --moment <seconds> --report <file> [part of a name …]
 *
 * Every file flows/<name>.flow.ts is a flow, and is done twice: on a phone and on a computer. `panel check web-flows`
 * calls this; docs/web.md says how to add a flow.
 */
import { globSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { named, sayWhereWhenStopped } from '../../tools/limits.ts';
import type { Flow, Size } from './flow.ts';
import { perform } from './stage.ts';
import { openWorld } from './world.ts';

const sizes: readonly Size[] = [
  { width: 390, height: 844, isPhone: true },
  { width: 1440, height: 900, isPhone: false },
];

sayWhereWhenStopped();
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    web: { type: 'string' },
    example: { type: 'string' },
    load: { type: 'string' },
    databases: { type: 'string' },
    moment: { type: 'string' },
    report: { type: 'string' },
  },
});
const need = (key: keyof typeof values): string => {
  const value = values[key];
  if (value === undefined) throw new Error(`--${key} is missing; the top of this file says what it is`);
  return value;
};

interface Job {
  readonly name: string;
  readonly flow: Flow;
  readonly size: Size;
}

const isFlow = (value: unknown): value is Flow =>
  typeof value === 'object' && value !== null && 'goal' in value && 'run' in value && typeof value.run === 'function';

async function readFlows(): Promise<Job[]> {
  const folder = resolve(import.meta.dirname, '..');
  const jobs: Job[] = [];
  for (const file of globSync('*.flow.ts', { cwd: folder }).sort()) {
    const name = basename(file, '.flow.ts');
    if (positionals.length > 0 && !positionals.some((part) => name.includes(part))) continue;
    const module: unknown = await import(resolve(folder, file));
    const found = typeof module === 'object' && module !== null && 'default' in module ? module.default : undefined;
    if (!isFlow(found)) throw new Error(`${file} has no flow as its default export`);
    for (const size of sizes) jobs.push({ name, flow: found, size });
  }
  return jobs;
}

const reportFile = resolve(need('report'));
const pictures = resolve(dirname(reportFile), 'pictures');
rmSync(pictures, { recursive: true, force: true });
mkdirSync(pictures, { recursive: true });

const jobs = await readFlows();
const databases = need('databases').split(',');
const browser = await chromium.launch();
const done: { name: string; goal: string; seconds: number; problems: readonly string[] }[] = [];

/** Several servers at once, each with one flow at a time. Every third serves the app that has the example page. */
async function work(database: string, isExample: boolean): Promise<void> {
  const left = (): Job | undefined => {
    const index = jobs.findIndex(({ flow }) => (flow.example ?? false) === isExample);
    return index < 0 ? undefined : jobs.splice(index, 1)[0];
  };
  let job = left();
  if (!job) return;
  const web = resolve(need(isExample ? 'example' : 'web'));
  const moment = Number(need('moment')) * 1000;
  const world = await named('the start of a server', () =>
    openWorld({ database, web, load: resolve(need('load')), moment }),
  );
  try {
    for (; job; job = left()) {
      const current = job;
      const name = `${current.name}-${current.size.width}`;
      const begin = performance.now();
      const problems = await named(name, () => perform(browser, world, current, pictures));
      done.push({ name, goal: current.flow.goal, seconds: (performance.now() - begin) / 1000, problems });
    }
  } finally {
    await named('the end of a server', () => world.close());
  }
}

try {
  await Promise.all(databases.map((database, index) => work(database, index % 3 === 1)));
} finally {
  await browser.close();
}
done.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
writeFileSync(reportFile, JSON.stringify(done, null, 1));
