import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { sides, type Side } from './sides.ts';
import { nodes, unsupported } from './nodes.ts';
import { pointNames, points, results, type Results } from './results.ts';

// Prints what both halves of the run found out, side by side, and says whether it is a pass. Called by run.sh with the
// folder of the results, how many seconds it took, and the fault that was put in, if any.

const [folder = '', took = '', fault = ''] = process.argv.slice(2);

function read(side: Side): Results {
  try {
    return results.parse(JSON.parse(readFileSync(resolve(folder, side, 'results.json'), 'utf8')));
  } catch (error) {
    const stopped = `its results cannot be read: ${error instanceof Error ? error.message.slice(0, 200) : ''}`;
    return { stopped, nodes: {}, points: {}, answers: {}, unsupported: {}, notes: [] };
  }
}
const halves = { old: read('old'), new: read('new') };

let [passed, all] = [0, 0];
function score(isPassed: boolean): string {
  all += 1;
  if (isPassed) passed += 1;
  return isPassed ? 'ok  ' : 'FAIL';
}
const short = (text: string, length = 420): string => (text.length > length ? `${text.slice(0, length)} ...` : text);

const unseen: Record<Side, number> = { old: 0, new: 0 };
/** One line for what a half found out. What it did not come to is a failure as well, and is only counted. */
function line(side: Side, before: string, result: { readonly ok: boolean; readonly said: string } | undefined): void {
  const mark = score(result?.ok === true);
  if (result) console.log(`${side}  ${mark} ${before}${short(result.said)}`);
  else unseen[side] += 1;
}

console.log(`Nodes: ${nodes.length} kinds and ways of transport`);
for (const { id, name } of nodes) {
  for (const side of sides) line(side, `${String(id).padStart(2)} ${name.padEnd(25)} `, halves[side].nodes[id]);
}

console.log('\nEverything else');
for (const name of pointNames) {
  if (sides.some((side) => halves[side].points[name])) console.log(points[name]);
  for (const side of sides) line(side, '', halves[side].points[name]);
}

/** The two networks have addresses of their own. One of them is in the settings for measuring, and in their checksum. */
const withoutAddress = (text: string): string =>
  text.replaceAll(/192\.0\.2\.\d+/g, '192.0.2.x').replaceAll(/"config_hash":"[0-9a-f]+"/g, '"config_hash":"x"');

console.log('\nBoth panels compared');
const inBoth = (question: string): boolean => sides.every((side) => question in halves[side].answers);
// a node asks what to measure once a minute, and that can be just when the panel is away
const questions = new Set(
  sides
    .flatMap((side) => Object.keys(halves[side].answers))
    .filter((question) => inBoth(question) || !question.includes('tcp-probe')),
);
const different = [...questions].filter(
  (question) =>
    withoutAddress(halves.old.answers[question] ?? '') !== withoutAddress(halves.new.answers[question] ?? ''),
);
const isSame = questions.size > 0 && different.length === 0;
console.log(
  `${score(isSame)} the first and the last answer to each question of each node are the same, byte for byte: ${questions.size - different.length} of ${questions.size}`,
);
for (const question of different.slice(0, 2)) {
  for (const side of sides)
    console.log(`      ${side}: ${question}: ${short(halves[side].answers[question] ?? '', 300)}`);
}
for (const { name } of unsupported) {
  const [before, now] = [halves.old.unsupported[name], halves.new.unsupported[name]];
  const isTried = before !== undefined && before === now;
  console.log(`${score(isTried)} XrayR does not manage "${name}", with both: ${short(now ?? 'not tried', 200)}`);
  if (!isTried) console.log(`      old: ${short(before ?? 'not tried', 200)}`);
}

for (const side of sides) {
  for (const note of halves[side].notes) console.log(`note, ${side}: ${short(note, 500)}`);
  if (unseen[side] > 0) console.log(`The half with the ${side} panel did not come to ${unseen[side]} of these things.`);
  if (halves[side].stopped) console.log(`The half with the ${side} panel ended early: ${short(halves[side].stopped)}`);
}
if (fault) console.log(`The fault "${fault}" was put between the nodes and the new panel on purpose.`);
const isPass = passed === all && !halves.old.stopped && !halves.new.stopped;
console.log(`It took ${took} seconds.`);
console.log(`RESULT node-program pass=${isPass} score=${passed}/${all}`);
process.exitCode = isPass ? 0 : 1;
