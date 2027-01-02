import { inOrder } from '../../components/in-order.ts';
import type { NodeRow, NodeStatus } from './answers.ts';
import { isSilent, rankOf, type Node } from './condition.ts';
import { isUnseen } from './one/settings/shown.ts';
import { outageOf, sameMoment, type Outage } from './outage.ts';

/** All nodes as they are now, as far as this page knows. */
export interface NodesNow {
  /** Those that need somebody first, the worst at the top, and the hidden ones last; then by name. */
  readonly nodes: readonly Node[];
  /** When this was the state of things, by the clock of the panel like every time here. */
  readonly at: number;
  /** When everything about them was read, and not only what changes all the time. */
  readonly listAt: number;
  readonly waiting: Waiting | null;
  /** Many of them stopped together. Null too while nodes are waited for: they may all be back in a moment. */
  readonly outage: Outage | null;
  /** When the nodes stopped whose outage was told last. It is the same one for as long as that hardly changes. */
  readonly toldOutage: number | null;
  /** What has happened since the answer before, as far as it is worth saying to somebody who only hears the page. */
  readonly news: NodeNews;
}

export interface NodeNews {
  /** They went offline. */
  readonly offline: readonly Node[];
  /** They were offline and check in again. */
  readonly back: readonly Node[];
  /** Customers could see them until now. */
  readonly hidden: readonly Node[];
  /** Many of them stopped together, and this answer is the first that says so. */
  readonly outage: Outage | null;
}

/** Nodes that are silent may still check in again, because something else than they was at fault. */
interface Waiting {
  readonly until: number;
  /** One that was last heard of before this had been silent already, and is not waited for. */
  readonly after: number;
}

/**
 * While the panel is away no node can check in, so all of them look offline when it is back, until each has asked once
 * more, which it does every minute. For this long the page waits instead of alarming. What is over is seen with the
 * next answer, 15 seconds later at most, so nobody waits for more than two minutes.
 */
export const patience = 105_000;
/** The panel calls a node online that it has heard of in this time. */
const onlineFor = 3 * 60_000;
/** Who has not looked for longer than this cannot tell whether nodes fell silent together or one after the other. */
const togetherWithin = 60_000;

/** The names of nodes and their limits change now and then: nobody has to load the page again for them. */
const listIsOldAfter = 5 * 60_000;

/** Whether the list has to be read again, because these answers are not about the same nodes, or it is old. */
export function isListOutdated(before: NodesNow, status: readonly NodeStatus[], now: number): boolean {
  if (now - before.listAt >= listIsOldAfter || status.length !== before.nodes.length) return true;
  const known = new Set(before.nodes.map(({ id }) => id));
  return status.some(({ id }) => !known.has(id));
}

/** What is known of the nodes with what the last question said about them. One that it does not name is gone. */
export function withStatus(before: NodesNow, status: readonly NodeStatus[]): readonly NodeRow[] {
  const known = new Map(before.nodes.map((node) => [node.id, node]));
  return status.flatMap((now) => {
    const row = known.get(now.id);
    return row ? [{ ...row, ...now, traffic: { ...row.traffic, ...now.traffic } }] : [];
  });
}

/** Whether more than half of the nodes that were online a moment ago are silent now. */
function fellTogether(rows: readonly NodeRow[], before: NodesNow): boolean {
  const wereOnline = new Set(before.nodes.filter(({ status }) => status.state === 'online').map(({ id }) => id));
  const seen = rows.filter((row) => row.visible && wereOnline.has(row.id));
  const silent = seen.filter(({ status }) => isSilent(status)).length;
  return silent > 1 && silent * 2 > seen.length;
}

/** Nothing is waited for by somebody who has just opened the page: there is nothing that could have changed. */
function waitingFrom(rows: readonly NodeRow[], { before, wasAway, at }: Around): Waiting | null {
  if (!before) return null;
  if (before.waiting && at < before.waiting.until) return before.waiting;
  if (!wasAway && !(at - before.at <= togetherWithin && fellTogether(rows, before))) return null;
  // those that were still waited for when the panel went away once more have not had their time
  return { until: at + patience, after: before.waiting?.after ?? before.at - onlineFor };
}

/**
 * Whether a node is offline, as far as that is certain: nobody knows it of a node that is waited for. One that is hidden
 * cannot check in, and when it is shown again that begins anew.
 */
function offlineFrom({ visible, status }: NodeRow, isAwaited: boolean, before: boolean | null): boolean | null {
  if (!visible) return null;
  if (isAwaited) return before;
  // one that is late after it was offline has checked in and stopped again
  return status.state === 'late' ? (before ?? false) : status.state === 'offline';
}

interface Around {
  /** What the page showed until now, if anything. */
  readonly before: NodesNow | undefined;
  /** The panel did not answer a moment ago. */
  readonly wasAway: boolean;
  /** What time it is. */
  readonly at: number;
}

/** What the page shows from now on. */
export function nodesFrom(
  rows: readonly NodeRow[],
  given: Around & {
    readonly listAt: number;
    /** What stands in place of a name of which nothing can be seen, before the number. Without it there is the number. */
    readonly unnamed?: string;
  },
): NodesNow {
  const waiting = waitingFrom(rows, given);
  const isAwaited = (row: NodeRow): boolean =>
    waiting !== null &&
    row.visible &&
    isSilent(row.status) &&
    Date.parse(row.status.last_check_in ?? '') > waiting.after;

  const names = Map.groupBy(rows, ({ name }) => name.trim());
  const labelOf = ({ id, name }: NodeRow): string => {
    const text = name.trim();
    if (isUnseen(text)) return `${given.unnamed ?? ''} #${id}`.trim();
    return (names.get(text)?.length ?? 0) > 1 ? `${text} #${id}` : text;
  };
  const wereSeen = new Set(given.before?.nodes.filter(({ visible }) => visible).map(({ id }) => id));
  const were = new Map(given.before?.nodes.map(({ id, wasOffline }) => [id, wasOffline]));
  const nodes = rows
    .map((row): Node => ({
      ...row,
      label: labelOf(row),
      isAwaited: isAwaited(row),
      wasOffline: offlineFrom(row, isAwaited(row), were.get(row.id) ?? null),
      isGone: false,
    }))
    .sort((a, b) => rankOf(a) - rankOf(b) || inOrder(a.label, b.label) || a.id - b.id);
  const outage = nodes.some((node) => node.isAwaited) ? null : outageOf(nodes);
  const told = given.before?.toldOutage ?? null;
  const stoppedAt = outage && Date.parse(outage.lastCheckIn);
  const isNews = stoppedAt !== null && (told === null || Math.abs(stoppedAt - told) > sameMoment);
  return {
    nodes,
    at: given.at,
    listAt: given.listAt,
    waiting,
    outage,
    toldOutage: stoppedAt ?? told,
    news: {
      offline: nodes.filter(({ id, wasOffline }) => wasOffline === true && were.get(id) === false),
      back: nodes.filter(({ id, wasOffline }) => wasOffline === false && were.get(id) === true),
      hidden: nodes.filter(({ id, visible }) => !visible && wereSeen.has(id)),
      outage: isNews ? outage : null,
    },
  };
}
