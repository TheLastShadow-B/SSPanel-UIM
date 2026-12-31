import type { Problem, Report } from './check.ts';
import type { Outcome } from './run.ts';

const maxLines = 40;
const maxWidth = 200;

const shorten = (text: string): string => {
  const line = text.replaceAll(/\s*\n\s*/g, ' ').trimEnd();
  return line.length > maxWidth ? `${line.slice(0, maxWidth - 1)}…` : line;
};

export const score = (outcome: Outcome): string =>
  outcome.state === 'not run' ? '0/0' : `${outcome.report.passed}/${outcome.report.total}`;

/** What is wrong, in full. */
export const problems = (outcome: Outcome): Report['differences'] => {
  if (outcome.state === 'not run') return [outcome.reason];
  if (outcome.state === 'failed' && outcome.report.differences.length === 0) return ['it did not say what is wrong'];
  return outcome.report.differences;
};

/** The lines of a problem: those for the screen, or all of them. */
export function linesOf(problem: string | Problem, all = false): readonly string[] {
  if (typeof problem === 'string') return [problem];
  const lines = all ? (problem.full ?? problem.lines) : problem.lines;
  return lines.map((line, index) => (index === 0 ? line : `  ${line}`));
}

/** One line per check, then the first problems of those that did not pass: about 40 lines in all. */
export function summary(outcomes: readonly Outcome[]): string[] {
  const words = { passed: 'ok     ', failed: 'FAIL   ', 'not run': 'NOT RUN' };
  const width = Math.max(...outcomes.map(({ check }) => check.name.length));
  const lines = outcomes.map((outcome) => {
    const note = outcome.state !== 'not run' && outcome.report.note ? `  (${outcome.report.note})` : '';
    return `${words[outcome.state]} ${outcome.check.name.padEnd(width)}  ${score(outcome).padStart(9)}  ${outcome.seconds.toFixed(1)}s${note}`;
  });
  for (const outcome of outcomes) {
    const counts = outcome.state === 'not run' ? [] : (outcome.report.counts ?? []);
    lines.push(...counts.map((text) => `  ${shorten(text)}`));
  }
  const bad = outcomes.filter(({ state }) => state !== 'passed');
  const room = Math.max(1, Math.floor((maxLines - 1 - lines.length) / Math.max(1, bad.length)) - 2);
  for (const outcome of bad) {
    const all = problems(outcome);
    const heading = outcome.state === 'not run' ? undefined : outcome.report.heading;
    lines.push(`${outcome.check.name}: ${shorten(heading ?? outcome.check.goal)}`);
    let [shown, free] = [0, room];
    for (const problem of all) {
      const own = linesOf(problem);
      // the first one is shown whatever its length, and none is cut in the middle
      if (shown > 0 && own.length > free) break;
      lines.push(...own.map((text) => `  ${shorten(text)}`));
      free -= own.length;
      shown++;
    }
    const more = all.length > shown ? `${all.length - shown} more, ` : '';
    lines.push(`  ${more}all of it in v2/.out/${outcome.check.name}.txt`);
  }
  return lines;
}
