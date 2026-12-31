import { randomInt } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { parseJson } from '../../packages/cli/src/lib/json.ts';
import { out, v2 } from '../../packages/cli/src/lib/paths.ts';
import { toPhpJson, toPhpYaml } from '../../packages/legacy/src/index.ts';
import { answer, type Answer, type Question } from '../../packages/legacy/src/testing/questions.ts';
import { fromWire } from '../../packages/legacy/src/testing/wire.ts';
import { caseQuestions } from './cases.ts';
import { Generator, simpler } from './generate.ts';
import { Php } from './php.ts';
import { Random } from './random.ts';

const functions = ['json', 'etag', 'yaml', 'datetime', 'hour', 'strtotime'] as const;
/** So many differences are printed for each function; all are counted. */
const shown = 3;

/** What is different, or undefined. The value comes first: when it did not arrive, the outputs mean nothing. */
function difference(ours: Answer | Error, php: Answer): string | undefined {
  if (ours instanceof Error) return `the new code failed: ${ours.message}`;
  if (ours.got !== php.got) return 'the two sides did not get the same value';
  return ours.output === php.output ? undefined : 'the outputs differ';
}

function ourAnswer(question: Question): Answer | Error {
  try {
    return answer(question);
  } catch (error) {
    return error instanceof Error ? error : new Error(String(error));
  }
}

/** The smallest question that still has a different answer, found by leaving out one thing after another. */
async function smallest(php: Php, question: Question): Promise<Question> {
  if (question.function !== 'json' && question.function !== 'yaml' && question.function !== 'etag') return question;
  let best = question;
  for (let round = 0; round < 200; round++) {
    const current = best;
    const smaller = simpler(current.value)
      // the node interface answers with arrays only
      .filter(
        (value) =>
          current.function !== 'etag' ||
          (value !== null && typeof value === 'object' && (Array.isArray(value) || 'm' in value)),
      )
      .map((value) => ({ ...current, value }))
      .sort((a, b) => JSON.stringify(a).length - JSON.stringify(b).length)
      .slice(0, 400);
    const answers = await php.answers(smaller);
    const found = smaller.find((candidate, index) => {
      const theirs = answers[index];
      return theirs !== undefined && difference(ourAnswer(candidate), theirs) !== undefined;
    });
    if (!found) return best;
    best = found;
  }
  return best;
}

const cut = (text: string): string =>
  text.length > 1500 ? `${text.slice(0, 1500)} … (${text.length} characters)` : text;
const show = (output: string | null): string => (output === null ? 'refused' : cut(JSON.stringify(output)));

async function report(php: Php, seed: number, question: Question): Promise<void> {
  const small = await smallest(php, question);
  const [theirs] = await php.answers([small]);
  if (!theirs) throw new Error('PHP gave no answer');
  const ours = ourAnswer(small);
  console.log(`DIFFERENT ${question.function}, seed ${seed}: ${difference(ours, theirs) ?? 'not the second time'}`);
  console.log(`  value ${cut(JSON.stringify(small))}`);
  console.log(`  php   ${show(theirs.output)}`);
  console.log(`  new   ${ours instanceof Error ? (ours.stack ?? ours.message) : show(ours.output)}`);
}

/** The longest of three, after the code is warm. */
function milliseconds(work: () => unknown): string {
  for (let i = 0; i < 3; i++) work();
  const times = [0, 1, 2].map(() => {
    const start = performance.now();
    work();
    return performance.now() - start;
  });
  return `${Math.max(...times).toFixed(1)} ms`;
}

export async function compare(args: readonly string[]): Promise<number> {
  const { values: options } = parseArgs({
    args: [...args],
    options: { seed: { type: 'string' }, count: { type: 'string' }, 'write-cases': { type: 'boolean' } },
  });
  const seed = Number(options.seed ?? randomInt(2 ** 32));
  const count = Number(options.count ?? 40_000);
  if (!Number.isInteger(seed) || !Number.isInteger(count) || count < 1)
    throw new Error('--seed and --count take a whole number');
  console.log(`seed ${seed}, ${count} values for each function`);

  const php = new Php();
  try {
    if (options['write-cases']) await writeCases(php);
    return (await compareAll(php, seed, count)) ? 0 : 1;
  } finally {
    await php.close();
  }
}

/** The file of `panel check legacy`, with what PHP answers now. */
async function writeCases(php: Php): Promise<void> {
  const cases = caseQuestions();
  const answers = await php.answers(cases.map(({ question }) => question));
  const versions = parseJson(readFileSync(resolve(v2, 'tools/reference/versions.json'), 'utf8'));
  const lines = cases.map((one, index) => ({ ...one, output: answers[index]?.output ?? null }));
  writeFileSync(
    resolve(out, 'legacy-cases.txt'),
    [versions, ...lines].map((line) => `${JSON.stringify(line)}\n`).join(''),
  );
  console.log(`wrote ${cases.length} cases to v2/.out/legacy-cases.txt`);
}

async function compareAll(php: Php, seed: number, count: number): Promise<boolean> {
  let passed = 0;
  let total = 0;

  for (const [index, name] of functions.entries()) {
    // a source of its own for each function, so that a change to one generator does not move the others
    const generator = new Generator(new Random(seed + index));
    let same = 0;
    let refused = 0;
    let characters = 0;
    const different: Question[] = [];
    for (let done = 0; done < count; done += 500) {
      const questions = Array.from({ length: Math.min(500, count - done) }, () => generator.question(name));
      const theirs = php.answers(questions);
      const ours = questions.map(ourAnswer);
      for (const [at, expected] of (await theirs).entries()) {
        const question = questions[at];
        const own = ours[at];
        if (!question || !own) throw new Error('PHP gave more answers than there were questions');
        if (expected.output === null) refused++;
        else characters += expected.output.length;
        if (difference(own, expected) === undefined) same++;
        else different.push(question);
      }
    }
    passed += same;
    total += count;
    console.log(
      `${same === count ? 'ok   ' : 'FAIL '} ${name.padEnd(9)} ${same}/${count} the same; PHP refused ${refused}, and wrote ${Math.round(characters / Math.max(1, count - refused))} characters on average`,
    );
    for (const question of different.slice(0, shown)) await report(php, seed, question);
  }

  // the chosen cases of `panel check legacy`: here PHP answers them again
  const chosen = caseQuestions().map(({ question }) => question);
  const answers = await php.answers(chosen);
  const different = chosen.filter((question, at) => {
    const expected = answers[at];
    return !expected || difference(ourAnswer(question), expected) !== undefined;
  });
  passed += chosen.length - different.length;
  total += chosen.length;
  console.log(
    `${different.length === 0 ? 'ok   ' : 'FAIL '} the chosen cases: ${chosen.length - different.length}/${chosen.length} the same`,
  );
  for (const question of different.slice(0, shown)) await report(php, seed, question);

  // the settings that the subscriptions start from: without nodes, with a few, and with many
  const generator = new Generator(new Random(seed + functions.length));
  for (const nodes of [0, 12, 200]) {
    const profiles = await php.profiles(Array.from({ length: nodes }, () => generator.proxy()));
    for (const { name, value, ...expected } of profiles) {
      for (const format of ['json', 'yaml'] as const) {
        total++;
        const question = { function: format, value };
        if (difference(ourAnswer(question), expected[format]) === undefined) {
          passed++;
          continue;
        }
        console.log(`FAIL  the profile "${name}" with ${nodes} nodes, as ${format}`);
        await report(php, seed, question);
      }
    }
    console.log(
      `      ${profiles.length} profiles with ${nodes} nodes: ${profiles.map(({ name }) => name).join(', ')}`,
    );
    const clash = profiles.find(({ name }) => name === 'clash');
    if (nodes === 200 && clash) {
      const subscription = fromWire(clash.value);
      console.log(`time  a subscription of 200 nodes as YAML: ${milliseconds(() => toPhpYaml(subscription))}`);
    }
  }
  const users = fromWire(generator.users(5000));
  console.log(`time  a list of 5000 users as JSON: ${milliseconds(() => toPhpJson(users))}`);

  console.log(`RESULT compare pass=${passed === total} score=${passed}/${total}`);
  return passed === total;
}
