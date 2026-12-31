import { globSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ChoiceError, faultsOfLists, mustPass, newPanel, readRecordings, testServer } from '@panel/replay';
import { v2 } from '../../lib/paths.ts';
import type { Check, NotRun, Report } from '../../runner/check.ts';
import { judge } from './judge.ts';
import { readArguments, replayed } from './replayed.ts';

const folder = resolve(v2, 'recordings');

/** The files themselves, and then the recordings that the new panel has to answer already. */
async function everything(): Promise<Report> {
  const files = globSync('**/*.*', { cwd: folder }).sort();
  const own = judge(new Map(files.map((file) => [file, readFileSync(resolve(folder, file), 'utf8')])));
  const lists = faultsOfLists(readRecordings());
  // a list that names what is not there cannot be replayed
  const replay = mustPass.length > 0 && lists.length === 0 ? await replayed(mustPass, newPanel()) : undefined;
  const counts = [...own.shown].map(([name, count]) => `${name.padEnd(32)} ${count}`);
  return {
    passed: own.passed + (lists.length === 0 ? 1 : 0) + (replay?.passed ?? 0),
    total: own.total + 1 + (replay?.total ?? 0),
    differences: [...lists, ...own.differences, ...(replay?.differences ?? [])],
    note: replay
      ? `${replay.passed} of the ${replay.total} recordings in must-pass.ts are identical`
      : `${own.recordings} recordings; ${mustPass.length === 0 ? 'must-pass.ts names no group yet' : 'nothing was replayed'}`,
    detail: ['Recordings that show each case:', ...counts].join('\n'),
  };
}

const check: Check = {
  name: 'recordings',
  goal: 'v2/recordings holds what the cases, the generator and the pinned old panel make, and the new panel answers the groups of must-pass.ts in the same way',
  needs: [],
  heavy: true,
  usage: '<group, or the beginning of a name, or all> [--test-server[=<fault>]]',
  async run(args): Promise<Report | NotRun> {
    if (args.length === 0) return everything();
    try {
      const { names, fault } = readArguments(args);
      return await replayed(names, fault === undefined ? newPanel() : testServer(fault === '' ? undefined : fault));
    } catch (error) {
      if (error instanceof ChoiceError) return { notRun: error.message };
      throw error;
    }
  },
};
export default check;
