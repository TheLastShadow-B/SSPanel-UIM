import type { Answer, Header } from '@panel/recorder';
import type { Difference } from './difference.ts';
import { jsonPath } from './json-path.ts';
import { pair, parting, sharedBytes, value } from './show.ts';

function byName(headers: readonly Header[]): ReadonlyMap<string, readonly string[]> {
  const found = new Map<string, string[]>();
  for (const { name, value: text } of headers) found.set(name, [...(found.get(name) ?? []), text]);
  return found;
}

/** Names count with their capitals. Of several headers with one name, the order counts. */
function compareHeaders(old: readonly Header[], now: readonly Header[]): readonly Difference[] {
  const [before, after] = [byName(old), byName(now)];
  const found: Difference[] = [];
  const spelled = new Set<string>();
  for (const [name, values] of before) {
    const other = [...after.keys()].find((one) => !before.has(one) && one.toLowerCase() === name.toLowerCase());
    if (after.has(name)) {
      const given = after.get(name) ?? [];
      const at = Array.from({ length: Math.max(values.length, given.length) }).findIndex(
        (_, i) => values[i] !== given[i],
      );
      if (at === -1) continue;
      const which = values.length > 1 || given.length > 1 ? `header ${name}, number ${at + 1}` : `header ${name}`;
      found.push({ part: 'header', lines: [which, ...pair(values[at] ?? null, given[at] ?? null)] });
    } else if (other !== undefined) {
      spelled.add(other);
      found.push({ part: 'header', lines: [`header ${name}: the new panel spells it ${other}`] });
    } else {
      found.push({ part: 'header', lines: [`header ${name}: missing; the old panel sent ${value(values[0] ?? '')}`] });
    }
  }
  for (const [name, [first = '']] of after) {
    if (before.has(name) || spelled.has(name)) continue;
    found.push({
      part: 'header',
      lines: [`header ${name}: the old panel did not send it; the new one says ${value(first)}`],
    });
  }
  return found;
}

const isJson = (text: string): boolean => {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
};

function compareBodies(old: Buffer, now: Buffer): readonly Difference[] {
  if (old.equals(now)) return [];
  const shared = sharedBytes(old, now);
  const text = old.toString();
  let where = '';
  if (old.length > 0 && isJson(text)) {
    const path = jsonPath(text, old.toString('utf8', 0, shared).length);
    where = ` at ${path === '' ? 'the top of the JSON' : path}`;
  } else if (old.includes('\n')) {
    where = ` in line ${old.toString('latin1', 0, shared).split('\n').length}`;
  }
  const sizes = old.length === now.length ? '' : `; ${old.length} bytes, and now ${now.length}`;
  return [{ part: 'body', lines: [`body${where} (byte ${shared + 1}${sizes})`, ...parting(old, now, shared)] }];
}

/** Everything in which two answers are different, the status first. */
export function compareAnswers(old: Answer, now: Answer): readonly Difference[] {
  return [
    ...(old.status === now.status
      ? []
      : [{ part: 'status', lines: [`status: the old panel ${old.status}, the new one ${now.status}`] } as const]),
    ...compareHeaders(old.headers, now.headers),
    ...compareBodies(old.body, now.body),
  ];
}
