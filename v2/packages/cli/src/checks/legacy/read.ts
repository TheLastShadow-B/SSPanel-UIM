import type { Question } from '../../../../legacy/src/testing/questions.ts';
import type { Wire, WireKey } from '../../../../legacy/src/testing/wire.ts';
import { array, isObject, object, parseJson, string } from '../../lib/json.ts';

/** Checks a value that comes from PHP or from a file; wire.ts describes the form. */
export function readWire(value: unknown): Wire {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(readWire);
  if (isObject(value)) {
    if (typeof value['i'] === 'string') return { i: value['i'] };
    if (typeof value['f'] === 'string') return { f: value['f'] };
    if (typeof value['b'] === 'string') return { b: value['b'] };
    return {
      m: array(value['m'], 'the items of a map').map((item) => {
        const [key, content] = array(item, 'an item of a map');
        return [readKey(key), readWire(content)] as const;
      }),
    };
  }
  throw new TypeError(`not a PHP value: ${JSON.stringify(value)}`);
}

const readInt = (value: unknown): { i: string } => ({ i: string(object(value, 'an int')['i'], 'an int') });
const readKey = (value: unknown): WireKey => (typeof value === 'string' ? value : readInt(value));

function readQuestion(from: unknown): Question {
  const question = object(from, 'a question');
  const { function: name, value } = question;
  switch (name) {
    case 'json':
    case 'yaml':
      return { function: name, value: readWire(value) };
    case 'etag':
      return { function: name, value: readWire(value), header: string(question['header'], 'header') };
    case 'datetime':
    case 'hour':
      return { function: name, value: readInt(value), zone: string(question['zone'], 'zone') };
    case 'strtotime':
      return {
        function: name,
        value: value === null ? null : string(value, 'value'),
        zone: string(question['zone'], 'zone'),
      };
    default:
      throw new TypeError(`no such function: ${JSON.stringify(name)}`);
  }
}

/** What PHP printed once, and the rule that the case is there for. */
export interface Case {
  readonly rule: string;
  readonly question: Question;
  /** null: PHP refuses the value. */
  readonly output: string | null;
}

/**
 * Reads cases.txt: the versions of the reference that wrote it in the first line, then one case in
 * each line, all as JSON.
 */
export function readCases(text: string): { versions: unknown; cases: Case[] } {
  const [versions, ...lines] = text.trimEnd().split('\n').map(parseJson);
  const cases = lines.map((line) => {
    const { rule, question, output } = object(line, 'a case');
    return {
      rule: string(rule, 'rule'),
      question: readQuestion(question),
      output: output === null ? null : string(output, 'output'),
    };
  });
  return { versions, cases };
}
