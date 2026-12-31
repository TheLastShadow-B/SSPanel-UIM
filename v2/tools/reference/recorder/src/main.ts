// Records groups on the reference panel. record.sh starts it, inside a container on the panel's network address:
//   node v2/tools/reference/recorder/src/main.ts <folder of the panel> <where to> <seed> <group>... or all
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checksum, makeDataset } from '@panel/dataset';
import { inSession, type DatabaseOptions } from '@panel/db/tools';
import { writeCoverage, type LinesOf } from './coverage.ts';
import { PanelDatabase } from './database.ts';
import { writeFile } from './format.ts';
import type { Group } from './case.ts';
import { groups } from './groups/index.ts';
import { readVersions } from './origin.ts';
import { Panel } from './panel.ts';
import { Recorder } from './record.ts';

const options: DatabaseOptions = {
  server: { host: '127.0.0.1', port: 3306 },
  name: 'sspanel',
  user: 'root',
  password: 'reference',
};

/** Only there while coverage is measured: PHP writes there which lines run. */
const coverageFolder = '/coverage';

/** Lines by file, from what coverage/request.php and coverage/lines.php write. */
function linesOf(texts: readonly string[], within?: LinesOf): Map<string, Set<number>> {
  const found = new Map<string, Set<number>>();
  for (const text of texts) {
    const files: unknown = JSON.parse(text);
    for (const [file, lines] of Object.entries(files ?? {})) {
      const can = within?.get(file);
      if ((within && !can) || !Array.isArray(lines)) continue;
      const seen = found.get(file) ?? new Set<number>();
      for (const line of lines.map(Number)) if (!can || can.has(line)) seen.add(line);
      found.set(file, seen);
    }
  }
  return found;
}

/** Takes what was written since the last time. */
function takeCoverage(): readonly string[] {
  const files = readdirSync(coverageFolder).filter((name) => name.endsWith('.ran'));
  const texts = files.flatMap((name) => readFileSync(join(coverageFolder, name), 'utf8').trimEnd().split('\n'));
  // PHP appends to its file for as long as it lives, so the file is emptied and stays
  for (const name of files) writeFileSync(join(coverageFolder, name), '');
  return texts.filter((text) => text !== '');
}

const [folder = '', out = '', seedText = '', ...names] = process.argv.slice(2);
if (!/^\d+$/.test(seedText) || names.length === 0) throw new Error('see the first lines of main.ts for how to call it');
const seed = Number(seedText);
const chosen = (names[0] === 'all' ? groups.map(({ name }) => name) : names).map((name) => {
  const group = groups.find((one) => one.name === name);
  if (!group) throw new Error(`there is no group ${name}; there are ${groups.map((one) => one.name).join(', ')}`);
  return group;
});

const { commit, versions } = readVersions();
const panel = new Panel(folder);
const measured = existsSync(coverageFolder)
  ? linesOf([readFileSync(join(coverageFolder, 'lines.json'), 'utf8')])
  : undefined;
const ran = new Map<string, LinesOf>();
// so that nobody takes an old one for the coverage of these recordings
rmSync(join(out, 'coverage.txt'), { force: true });
try {
  await inSession(options, async (session) => {
    let recorder: Recorder | undefined;
    let last: Group | undefined;
    for (const one of chosen) {
      const { name: group, size, files } = one;
      const dataset = makeDataset(seed, size);
      if (!recorder || last?.size !== size) {
        recorder = await Recorder.start(panel, await PanelDatabase.open(session, options, dataset), dataset);
      }
      last = one;
      const origin = { group, commit, seed, size, dataset: checksum(dataset), versions };
      const where = join(out, group);
      rmSync(where, { recursive: true, force: true });
      mkdirSync(where, { recursive: true });
      if (measured) takeCoverage();
      const start = performance.now();
      let [count, bytes] = [0, 0];
      for (const file of files) {
        const recordings = await recorder.file(file);
        const text = writeFile({ origin, recordings });
        writeFileSync(join(where, `${file.name}.txt`), text);
        count += recordings.length;
        bytes += Buffer.byteLength(text);
      }
      await recorder.finish();
      if (measured) ran.set(group, linesOf(takeCoverage(), measured));
      const seconds = ((performance.now() - start) / 1000).toFixed(1);
      console.log(`${group}: ${count} recordings, ${Math.ceil(bytes / 1024)} KB, in ${seconds} s`);
    }
  });
  if (measured) writeFileSync(join(out, 'coverage.txt'), writeCoverage({ commit, seed, lines: measured, ran }));
} finally {
  panel.close();
}
