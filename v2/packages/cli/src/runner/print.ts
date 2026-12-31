import type { Outcome } from './run.ts';

const maxLines = 40;
const maxWidth = 200;

const shorten = (text: string): string => {
  const line = text.replaceAll(/\s*\n\s*/g, ' ').trim();
  return line.length > maxWidth ? `${line.slice(0, maxWidth - 1)}…` : line;
};

export const score = (outcome: Outcome): string =>
  outcome.state === 'not run' ? '0/0' : `${outcome.report.passed}/${outcome.report.total}`;

/** What is wrong, in full. */
export const problems = (outcome: Outcome): readonly string[] => {
  if (outcome.state === 'not run') return [outcome.reason];
  if (outcome.state === 'failed' && outcome.report.differences.length === 0) return ['it did not say what is wrong'];
  return outcome.report.differences;
};

/** One line per check, then the first problems of those that did not pass: about 40 lines in all. */
export function summary(outcomes: readonly Outcome[]): string[] {
  const words = { passed: 'ok     ', failed: 'FAIL   ', 'not run': 'NOT RUN' };
  const width = Math.max(...outcomes.map(({ check }) => check.name.length));
  const lines = outcomes.map((outcome) => {
    const note = outcome.state !== 'not run' && outcome.report.note ? `  (${outcome.report.note})` : '';
    return `${words[outcome.state]} ${outcome.check.name.padEnd(width)}  ${score(outcome).padStart(9)}  ${outcome.seconds.toFixed(1)}s${note}`;
  });
  const bad = outcomes.filter(({ state }) => state !== 'passed');
  const room = Math.max(1, Math.floor((maxLines - 1 - lines.length) / Math.max(1, bad.length)) - 2);
  for (const outcome of bad) {
    const all = problems(outcome);
    lines.push(`${outcome.check.name}: ${shorten(outcome.check.goal)}`);
    lines.push(...all.slice(0, room).map((text) => `  ${shorten(text)}`));
    const more = all.length > room ? `${all.length - room} more, ` : '';
    lines.push(`  ${more}all of it in v2/.out/${outcome.check.name}.txt`);
  }
  return lines;
}
