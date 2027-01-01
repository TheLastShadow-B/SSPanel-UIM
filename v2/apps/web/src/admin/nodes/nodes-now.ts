import type { NodeRow, NodeStatus } from './answers.ts';
import { rankOf, type Node } from './condition.ts';

/** All nodes as they are now, as far as this page knows. */
export interface NodesNow {
  /** Those that need somebody first, the worst at the top, and the hidden ones last; then by name. */
  readonly nodes: readonly Node[];
  /** When everything about them was read, and not only what changes all the time. */
  readonly listAt: number;
  /** Until when nodes that are silent may still check in again. 0 when there is no reason to wait. */
  readonly patientUntil: number;
}

/**
 * While the panel is away no node can check in, so all of them look offline when it is back, until each has asked once
 * more, which it does every minute. For this long the page waits instead of alarming. What is over is seen with the
 * next answer, 15 seconds later at most, so nobody waits for more than two minutes.
 */
export const patience = 105_000;

/** The names of nodes and their limits change now and then: nobody has to load the page again for them. */
const listIsOldAfter = 5 * 60_000;

/** Names in Chinese order, and "HK 2" before "HK 10". */
const byName = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });

const isSilent = ({ status }: NodeStatus): boolean => status.state === 'late' || status.state === 'offline';

/** Whether the list has to be read again, because these answers about it do not fit it any more. */
export function isListOutdated(before: NodesNow, status: readonly NodeStatus[], now: number): boolean {
  if (now - before.listAt >= listIsOldAfter || status.length !== before.nodes.length) return true;
  const known = new Map(before.nodes.map((node) => [node.id, node]));
  return status.some((node) => {
    const row = known.get(node.id);
    // a hidden node never has a problem, and one that customers see has one when it is silent
    return row === undefined || (row.visible ? isSilent(node) && node.problem === null : node.problem !== null);
  });
}

/** What is known of the nodes with what the last question said about them. One that it does not name is gone. */
export function withStatus(before: NodesNow, status: readonly NodeStatus[]): readonly NodeRow[] {
  const known = new Map(before.nodes.map((node) => [node.id, node]));
  return status.flatMap((now) => {
    const row = known.get(now.id);
    return row ? [{ ...row, ...now, traffic: { ...row.traffic, ...now.traffic } }] : [];
  });
}

/** What the page shows from now on. */
export function nodesFrom(
  rows: readonly NodeRow[],
  {
    before,
    wasAway,
    now,
    listAt,
  }: {
    /** What it showed until now, if anything. */
    readonly before: NodesNow | undefined;
    /** The question before this one had no answer. */
    readonly wasAway: boolean;
    readonly now: number;
    readonly listAt: number;
  },
): NodesNow {
  const known = new Map(before?.nodes.map((node) => [node.id, node]));
  // nothing is known of before, so each that has ever checked in may have been online
  const wasOnline = ({ id }: NodeRow): boolean => before === undefined || known.get(id)?.status.state === 'online';
  const seen = rows.filter((row) => row.visible);
  const wereOnline = seen.filter(wasOnline);
  const fellSilent = wereOnline.filter(isSilent).length;
  const fellTogether = before !== undefined && fellSilent > 1 && fellSilent * 2 > wereOnline.length;
  const isPatient = before !== undefined && now < before.patientUntil;
  const patientUntil = isPatient ? before.patientUntil : wasAway || fellTogether ? now + patience : 0;
  const isAwaited = (row: NodeRow): boolean =>
    now < patientUntil && row.visible && isSilent(row) && (wasOnline(row) || known.get(row.id)?.isAwaited === true);

  const names = Map.groupBy(rows, ({ name }) => name.trim());
  const labelOf = ({ id, name }: NodeRow): string => {
    const text = name.trim();
    return text === '' || (names.get(text)?.length ?? 0) > 1 ? `${text} #${id}`.trim() : text;
  };
  const nodes = rows.map((row): Node => ({
    ...row,
    label: labelOf(row),
    isAwaited: isAwaited(row),
    isGone: false,
  }));
  return {
    nodes: nodes.sort((a, b) => rankOf(a) - rankOf(b) || byName.compare(a.label, b.label) || a.id - b.id),
    listAt,
    patientUntil,
  };
}
