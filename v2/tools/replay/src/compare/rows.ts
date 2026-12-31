import type { Change } from '@panel/recorder';
import type { Difference } from './difference.ts';
import { pair, value } from './show.ts';

const nameOf = ({ table, key }: Change): string =>
  `${table} ${Object.entries(key)
    .map(([column, text]) => `${column}=${text}`)
    .join(' ')}`;

/** What happened to a row, in the words of a recording. */
const deed = ({ before, after }: Change): string =>
  before === undefined ? 'added' : after === undefined ? 'removed' : 'changed';

/** The columns of a change with their values, as far as they fit on a line. */
const content = ({ before, after }: Change): string =>
  Object.entries(after ?? before ?? {})
    .map(([column, text]) => `${column} ${value(text)}`)
    .join(', ');

function compareRow(old: Change, now: Change): readonly Difference[] {
  const name = nameOf(old);
  if (deed(old) !== deed(now)) {
    return [{ part: 'row', lines: [`row ${name}: the old panel ${deed(old)} it, the new one ${deed(now)} it`] }];
  }
  const found: Difference[] = [];
  const side = deed(old) === 'removed' ? 'before' : 'after';
  const [was, is] = [old[side] ?? {}, now[side] ?? {}];
  for (const column of new Set([...Object.keys(was), ...Object.keys(is)])) {
    const [left, right] = [was[column], is[column]];
    if (left === right) continue;
    // of a row that changed, only the columns that did are listed
    if (left === undefined) {
      const rest = deed(old) === 'changed' ? 'the old panel left it as it was' : 'the old panel has no such column';
      found.push({
        part: 'row',
        lines: [`row ${name}, column ${column}: ${rest}`, `new panel   ${value(right ?? null)}`],
      });
    } else if (right === undefined) {
      found.push({
        part: 'row',
        lines: [`row ${name}, column ${column}: the new panel left it as it was`, `old panel   ${value(left)}`],
      });
    } else {
      found.push({ part: 'row', lines: [`row ${name}, column ${column}`, ...pair(left, right)] });
    }
  }
  return found;
}

/** Compares the changed rows of all tables, whether the recording names the table or not. */
export function compareRows(old: readonly Change[], now: readonly Change[]): readonly Difference[] {
  const after = new Map(now.map((change) => [nameOf(change), change]));
  const before = new Set(old.map(nameOf));
  return [
    ...old.flatMap((change): readonly Difference[] => {
      const other = after.get(nameOf(change));
      if (other) return compareRow(change, other);
      const line = `row ${nameOf(change)}: the old panel ${deed(change)} it, the new one did not`;
      return [{ part: 'row', lines: [line, `old panel   ${content(change)}`] }];
    }),
    ...now
      .filter((change) => !before.has(nameOf(change)))
      .map((change): Difference => {
        const line = `row ${nameOf(change)}: the new panel ${deed(change)} it, the old one did not`;
        return { part: 'row', lines: [line, `new panel   ${content(change)}`] };
      }),
  ];
}
