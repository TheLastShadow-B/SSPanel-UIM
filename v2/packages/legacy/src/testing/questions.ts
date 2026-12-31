import { matchesEtag } from '../etag/etag.ts';
import { toPhpJson } from '../json/json.ts';
import { nodeAnswer } from '../node-answer/node-answer.ts';
import { phpDateTime, phpHour, phpStrtotime } from '../time/time.ts';
import { PhpEncodeError, PhpFloat, type PhpArrayValue, type PhpValue } from '../value/value.ts';
import { toPhpYaml } from '../yaml/yaml.ts';
import { fingerprint, fromWire, type Wire } from './wire.ts';

/** One call, as answer.php and this code are both asked to make it. */
export type Question =
  | { readonly function: 'json' | 'yaml'; readonly value: Wire }
  /** "{etag}" in the header stands for the ETag of the value. */
  | { readonly function: 'etag'; readonly value: Wire; readonly header: string }
  | { readonly function: 'datetime' | 'hour'; readonly value: { readonly i: string }; readonly zone: string }
  | { readonly function: 'strtotime'; readonly value: string | null; readonly zone: string };

export interface Answer {
  /** The fingerprint of the value that this side has. */
  readonly got: string;
  /** What the function returns, or null when it refuses the value. */
  readonly output: string | null;
}

/** Status, ETag and body of an answer to a node. "{etag}" in the header stands for the ETag. */
function nodeInterface(value: Wire, header: string): string {
  const data = fromWire(value);
  if (!isArray(data)) throw new TypeError('the node interface answers with arrays only');
  const { body, etag } = nodeAnswer(data);
  return matchesEtag(etag, header.replaceAll('{etag}', etag)) ? '304\n\n' : `200\n${etag}\n${body}`;
}

const isArray = (value: PhpValue): value is PhpArrayValue =>
  typeof value === 'object' && value !== null && !(value instanceof PhpFloat) && !(value instanceof Uint8Array);

function output(question: Question): string | null {
  switch (question.function) {
    case 'json':
      return toPhpJson(fromWire(question.value));
    case 'yaml':
      return toPhpYaml(fromWire(question.value));
    case 'etag':
      return nodeInterface(question.value, question.header);
    case 'datetime':
      return phpDateTime(new Date(Number(question.value.i) * 1000), question.zone);
    case 'hour':
      return phpHour(new Date(Number(question.value.i) * 1000), question.zone);
    case 'strtotime':
      // PHP throws for null; here the compiler does not let it through
      return question.value === null ? null : String(phpStrtotime(question.value, question.zone));
  }
}

/** The answer of the new code. Any other exception than a refusal is a mistake, and is not caught. */
export function answer(question: Question): Answer {
  const got = fingerprint(fromWire(question.value));
  try {
    return { got, output: output(question) };
  } catch (error) {
    if (error instanceof PhpEncodeError) return { got, output: null };
    throw error;
  }
}
