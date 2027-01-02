import { isRecord } from '../../../../api/read.ts';
import type { Wording } from '../../../wording/index.ts';
import type { WholeNode } from '../answers.ts';

type Words = Wording['nodes']['settings'];

/** What is read in place of a name that is written. One that holds others says what those are called in it. */
interface Group {
  readonly name: string;
  readonly inside: Names;
}
type Names = Readonly<Record<string, string | Group>>;

/** What is seen in the place of one value. */
export type Single =
  /** As it is stored. */
  | { readonly is: 'text'; readonly text: string }
  /** Nothing can be seen of it, and a word of ours says so. */
  | { readonly is: 'word'; readonly word: string }
  /** The panel keeps it to itself. Of an address on the web it tells the host, and never more than that. */
  | { readonly is: 'hidden'; readonly host: string | null };
export type Shown =
  | Single
  | { readonly is: 'list'; readonly items: readonly Single[] }
  | { readonly is: 'group'; readonly settings: readonly Setting[] };
export interface Setting {
  readonly name: string;
  readonly shown: Shown;
}

/** Spaces, and letters that are drawn as nothing. Whoever looks at them takes them for an empty text. */
export const isUnseen = (text: string): boolean => /^[\s\p{C}\p{Z}]*$/u.test(text);

function singleOf(value: unknown, words: Words): Single {
  if (value === null) return { is: 'word', word: words.notSet };
  if (value === '') return { is: 'word', word: words.empty };
  if (typeof value === 'string' && isUnseen(value)) return { is: 'word', word: words.blank };
  if (typeof value === 'boolean') return { is: 'text', text: value ? words.yes : words.no };
  return { is: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) };
}

const isSingle = (shown: Shown): shown is Single => shown.is !== 'list' && shown.is !== 'group';

function shownOf(value: unknown, inside: Names, words: Words): Shown {
  const empty: Single = { is: 'word', word: words.empty };
  if (Array.isArray(value)) {
    const items = value.map((item: unknown) => shownOf(item, inside, words));
    if (items.length === 0) return empty;
    if (items.every(isSingle)) return { is: 'list', items };
    return { is: 'group', settings: items.map((shown, index) => ({ name: words.item(index + 1), shown })) };
  }
  if (isRecord(value)) {
    // no setting can look like this: the value of one called "hidden" would be hidden itself
    if (value['hidden'] === true)
      return { is: 'hidden', host: typeof value['host'] === 'string' ? value['host'] : null };
    const settings = settingsIn(value, inside, words);
    return settings.length === 0 ? empty : { is: 'group', settings };
  }
  return singleOf(value, words);
}

/**
 * Those that hold others come last, so that nothing below them is taken for a part of them. Apart from that, those that
 * are known come first and always in the same order, so that one node can be compared with the next, and then the others
 * as they are written.
 */
function settingsIn(written: Readonly<Record<string, unknown>>, names: Names, words: Words): readonly Setting[] {
  const order = new Map(Object.keys(names).map((name, place) => [name, place]));
  return Object.entries(written)
    .map(([name, value]) => {
      // a name can be one that every object has, such as "constructor"
      const known = Object.hasOwn(names, name) ? names[name] : undefined;
      const { name: called, inside } = typeof known === 'object' ? known : { name: known ?? name, inside: {} };
      return {
        name: isUnseen(called) ? words.noName : called,
        shown: shownOf(value, inside, words),
        place: order.get(name) ?? order.size,
      };
    })
    .toSorted((a, b) => Number(a.shown.is === 'group') - Number(b.shown.is === 'group') || a.place - b.place);
}

/** The settings of the protocol of a node by names that can be read, or why there are none. */
export function settingsOf(
  { config, config_problem: problem }: Pick<WholeNode, 'config' | 'config_problem'>,
  words: Words,
): { readonly settings: readonly Setting[] } | { readonly problem: keyof Words['problems'] } {
  if (problem !== null) return { problem };
  const settings = settingsIn(config ?? {}, words.names, words);
  return settings.length === 0 ? { problem: 'empty' } : { settings };
}
