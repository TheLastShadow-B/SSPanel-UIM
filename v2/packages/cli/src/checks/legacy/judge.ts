// This package does not list packages/legacy among its dependencies, hence the path.
import { answer, type Question } from '../../../../legacy/src/testing/questions.ts';
import type { Case } from './read.ts';

function ourOutput(question: Question): string {
  try {
    return show(answer(question).output);
  } catch (error) {
    return `an error: ${error instanceof Error ? error.message : String(error)}`;
  }
}

const show = (output: string | null): string => (output === null ? 'refused' : JSON.stringify(output));
const cut = (text: string): string => (text.length > 300 ? `${text.slice(0, 300)} …` : text);

/** One line for each case in which the new code prints something else than PHP did. */
export const judge = (cases: readonly Case[]): string[] =>
  cases.flatMap(({ rule, question, output }) => {
    const ours = ourOutput(question);
    const php = show(output);
    return ours === php ? [] : [`${rule}: ${cut(JSON.stringify(question))} gives ${cut(ours)}, PHP gives ${cut(php)}`];
  });
