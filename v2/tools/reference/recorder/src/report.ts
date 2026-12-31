// Compares folders of recordings and says what they cover. record.sh starts it:
//   node v2/tools/reference/recorder/src/report.ts <folder>...
// The first folder has to have coverage. The others are compared with it; coverage.txt only where it is there.
import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { holds, makeDataset } from '@panel/dataset';
import { judge, readCoverage, writeRanges } from './coverage.ts';
import { readFile } from './format.ts';
import { groups } from './groups/index.ts';
import { required } from './required.ts';

const [first = '', ...others] = process.argv.slice(2);
const notCovered = readFileSync('v2/recordings/not-covered.txt', 'utf8');
const filesOf = (folder: string): Map<string, Buffer> =>
  new Map(
    globSync('**/*.txt', { cwd: folder })
      .filter((file) => file !== 'not-covered.txt')
      .sort()
      .map((file) => [file, readFileSync(join(folder, file))]),
  );

let [passed, total] = [0, 0];
const expect = (right: boolean, wrong: string): void => {
  total++;
  if (right) passed++;
  else console.log(`  WRONG ${wrong}`);
};

/** The first line that is different. */
function difference(a: string, b: string): string {
  const [left, right] = [a.split('\n'), b.split('\n')];
  const at = left.findIndex((line, index) => line !== right[index]);
  const line = at === -1 ? left.length : at;
  const short = (text: string | undefined): string =>
    text === undefined ? 'nothing' : JSON.stringify(text.slice(0, 120));
  return `line ${line + 1}: ${short(left[line])} here, ${short(right[line])} there`;
}

const files = filesOf(first);
const recordings = [...files].filter(([file]) => file !== 'coverage.txt');
for (const folder of others) {
  const there = filesOf(folder);
  let differing = 0;
  console.log(`${first} and ${folder}`);
  for (const file of new Set([...files.keys(), ...there.keys()])) {
    const [here, also] = [files.get(file), there.get(file)];
    if (file === 'coverage.txt' && !also) continue;
    const same = here !== undefined && also !== undefined && here.equals(also);
    if (!same) {
      const long = Math.max(here?.length ?? 0, also?.length ?? 0);
      for (let i = 0; i < long; i++) if (here?.[i] !== also?.[i]) differing++;
    }
    expect(
      same,
      here && also ? `${file} ${difference(here.toString(), also.toString())}` : `${file} is only in one of them`,
    );
  }
  console.log(`  ${differing} differing bytes in ${files.size} files`);
}

const coverage = readCoverage((files.get('coverage.txt') ?? '').toString());
console.log('\nLines of the old code that ran');
let [ran, can] = [0, 0];
for (const { file, total: all, covered, excused, missing, stale } of judge(coverage, notCovered)) {
  const lines = coverage.lines.get(file) ?? new Set();
  console.log(
    `  ${file.padEnd(48)} ${`${covered}/${all}`.padStart(8)}${excused > 0 ? `, ${excused} with a reason` : ''}`,
  );
  expect(
    missing.size === 0,
    `${file}:${writeRanges(missing, lines)} did not run, and not-covered.txt does not say why`,
  );
  expect(stale.size === 0, `${file}:${writeRanges(stale, lines)} ran, and not-covered.txt says that it does not`);
  ran += covered;
  can += all;
}
console.log(`  ${'together'.padEnd(48)} ${`${ran}/${can}`.padStart(8)}`);

const shown = new Map(Object.keys(required).map((name) => [name, 0]));
let count = 0;
for (const [, text] of recordings) {
  for (const one of readFile(text.toString()).recordings) {
    count++;
    for (const show of one.shows) shown.set(show, (shown.get(show) ?? 0) + 1);
  }
}
const table = (cells: readonly string[], columns: number): void => {
  const width = Math.floor(120 / columns);
  for (let i = 0; i < cells.length; i += columns) {
    const row = cells.slice(i, i + columns).map((cell) => cell.padEnd(width));
    console.log(`  ${row.join('')}`.trimEnd());
  }
};
console.log('\nRecordings that show each case');
// an option of a node has four cases, which stand together: there/missing/empty/wrong
const cells = new Map<string, string>();
for (const [name, number] of shown) {
  const option =
    /^(\w+-(?:shadowsocks|ss2022|tuic|vmess|vless|trojan|hysteria2)-.+)-(?:there|missing|empty|wrong)$/.exec(name)?.[1];
  const before = option === undefined ? undefined : cells.get(option);
  cells.set(option ?? name, before === undefined ? String(number) : `${before}/${number}`);
}
table(
  [...cells].map(([name, number]) => `${number.padStart(7)} ${name}`),
  3,
);
for (const [name, number] of shown) expect(number > 0, `no recording shows "${name}"`);

for (const size of new Set(groups.map((group) => group.size))) {
  console.log(`\nRows of the dataset "${size}" for each thing it has to hold`);
  const held = holds(makeDataset(coverage.seed, size), size);
  table(
    held.map(({ what, count: rows }) => `${String(rows).padStart(4)} ${what}`),
    2,
  );
  for (const { what, count: rows } of held) expect(rows > 0, `the dataset "${size}" has nothing for "${what}"`);
}

const bytes = recordings.reduce((sum, [, text]) => sum + text.length, 0);
console.log(`\n${count} recordings, ${Math.ceil(bytes / 1024)} KB, seed ${coverage.seed}`);
const pass = passed === total;
console.log(`RESULT ${others.length > 0 ? 'check-recordings' : 'coverage'} pass=${pass} score=${passed}/${total}`);
process.exitCode = pass ? 0 : 1;
