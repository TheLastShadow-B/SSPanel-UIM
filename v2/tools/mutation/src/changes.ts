/** One small change of the code, as the report of Stryker describes it. */
export interface Mutant {
  readonly id: string;
  readonly status: string;
  readonly replacement: string;
  readonly start: Position;
  readonly end: Position;
  readonly reason: string;
}

/** Both count from 1. */
export interface Position {
  readonly line: number;
  readonly column: number;
}

/** A change, named by the text around it, so that the name stays the same when lines are added above. */
export interface Change {
  readonly id: string;
  /** Relative to v2. */
  readonly file: string;
  /** Only for the reader: where it is at the moment. */
  readonly line: number;
  /** The line of the code in which the change begins. */
  readonly place: string;
  /** What stands there, an arrow, and what stands there instead. */
  readonly change: string;
  readonly status: string;
  readonly reason: string;
}

const oneLine = (text: string): string => text.replaceAll(/\s+/g, ' ').trim();

function between(lines: readonly string[], start: Position, end: Position): string {
  if (start.line === end.line) return (lines[start.line - 1] ?? '').slice(start.column - 1, end.column - 1);
  return [
    (lines[start.line - 1] ?? '').slice(start.column - 1),
    ...lines.slice(start.line, end.line - 1),
    (lines[end.line - 1] ?? '').slice(0, end.column - 1),
  ].join('\n');
}

/** What identifies a change in the list and between two runs. */
export const nameOf = ({ file, place, change }: Pick<Change, 'file' | 'place' | 'change'>): string =>
  [file, place, change].join('\t');

/**
 * Names the changes of one file. Two rules of Stryker can lead to the same text; that is one change. The same change
 * in two lines with the same text is two, and the later ones get a number.
 */
export function changesOf(file: string, source: string, mutants: readonly Mutant[]): Change[] {
  const lines = source.split('\n');
  const ordered = [...mutants].sort(
    (a, b) =>
      a.start.line - b.start.line ||
      a.start.column - b.start.column ||
      a.end.line - b.end.line ||
      a.end.column - b.end.column ||
      (a.replacement < b.replacement ? -1 : 1),
  );
  const same = new Set<string>();
  const times = new Map<string, number>();
  return ordered.flatMap(({ id, status, replacement, start, end, reason }) => {
    const at = JSON.stringify([start, end, replacement]);
    if (same.has(at)) return [];
    same.add(at);
    const text = oneLine(lines[start.line - 1] ?? '');
    const change = `${oneLine(between(lines, start, end))} → ${oneLine(replacement) || '(nothing)'}`;
    const key = nameOf({ file, place: text, change });
    const time = (times.get(key) ?? 0) + 1;
    times.set(key, time);
    const place = time === 1 ? text : `${text} (no. ${time})`;
    return [{ id, file, line: start.line, place, change, status, reason }];
  });
}
