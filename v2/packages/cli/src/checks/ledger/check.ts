import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { projectFiles } from '../../lib/files.ts';
import { root } from '../../lib/paths.ts';
import type { Check } from '../../runner/check.ts';
import { checkNames } from '../../runner/registry.ts';
import { brief, judge, table, type OldCode } from './judge.ts';
import { ledgerFiles } from './ledger.ts';
import { readCommand, readConfig, readJobs, readRoutes, readSettings, readTemplates } from './old-code.ts';

const read = (path: string): string => readFileSync(resolve(root, path), 'utf8');

async function oldCode(): Promise<OldCode> {
  const files = await projectFiles(['src/Command', 'resources']);
  const commands = files
    .filter((file) => /^src\/Command\/[^/]+\.php$/.test(file))
    .map((file) => readCommand(file, read(file)));
  return {
    route: readRoutes('app/routes.php', read('app/routes.php')),
    setting: readSettings('config/settings.json', read('config/settings.json')),
    config: readConfig('config/.config.example.php', read('config/.config.example.php')),
    ...readTemplates(files),
    command: commands.flatMap(({ command }) => command ?? []),
    subcommand: commands.flatMap(({ subcommands }) => subcommands),
    job: readJobs('src/Command/Cron.php', read('src/Command/Cron.php')),
  };
}

const check: Check = {
  name: 'ledger',
  goal: 'v2/docs/ledger has exactly one row for each thing the old panel does, and closed rows name their proof',
  needs: [],
  async run() {
    const old = await oldCode();
    for (const [kind, things] of Object.entries(old)) {
      if (things.length === 0) return { notRun: `it found no ${kind} in the old code` };
    }
    // Only files that are part of the project count: a row must not lean on a file nobody else has.
    const present = new Set(await projectFiles(['.']));
    const cache = new Map<string, readonly string[]>();
    const lines = (path: string): readonly string[] | undefined => {
      if (!present.has(path)) return undefined;
      const known = cache.get(path) ?? read(path).split('\n');
      cache.set(path, known);
      return known;
    };
    const result = judge(ledgerFiles(), old, { lines, checks: checkNames() });
    const { rows, missing, unknown, malformed, passed, total } = result;
    return {
      passed,
      total,
      differences: [
        ...missing.map((text) => `missing: ${text}`),
        ...unknown.map((text) => `unknown: ${text}`),
        ...malformed.map((text) => `malformed: ${text}`),
      ],
      note: `${missing.length} missing, ${unknown.length} unknown, ${malformed.length} malformed; ${brief(rows)}`,
      detail: table(rows),
    };
  },
};
export default check;
