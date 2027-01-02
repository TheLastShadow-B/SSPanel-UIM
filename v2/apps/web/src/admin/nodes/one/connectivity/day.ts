import { spanText, whenText } from '../../../../components/time.ts';
import type { ComponentWording } from '../../../../components/wording.ts';
import type { Wording } from '../../../wording/index.ts';
import { carrierNames, type CarrierName } from '../../answers.ts';
import type { Node } from '../../condition.ts';
import type { Connectivity } from '../answers.ts';
import { isFromBefore, troublesOf, type Trouble } from '../overview/troubles.ts';
import { isUnseen } from '../settings/shown.ts';

type Words = Wording['nodes'];
export type CellState = Connectivity['carriers'][CarrierName]['cells'][number]['state'];

const minute = 60_000;

/**
 * A moment in the zone that the API writes its times in. Where the clocks were changed in these 24 hours, what was
 * before that is an hour off: the answer has the zone of each end, and not when it changed.
 */
function written(moment: number, { to }: Connectivity): string {
  const [zone = 'Z', sign, hours, minutes] = /(?:Z|([+-])(\d\d):(\d\d))$/.exec(to) ?? [];
  const ahead = (sign === '-' ? -1 : 1) * (Number(hours ?? 0) * 60 + Number(minutes ?? 0)) * minute;
  return new Date(moment + ahead).toISOString().slice(0, 19) + zone;
}

const beginOf = (day: Connectivity, cell: number): string =>
  written(Date.parse(day.from) + cell * day.cell_minutes * minute, day);

/** Whether there is anything to draw: one that nobody measures and nobody measured has no day. */
export const hasDay = ({ carriers }: Connectivity, name: CarrierName): boolean =>
  carriers[name].state !== 'not_tested' || carriers[name].availability_percent !== null;

/** Cells side by side that say the same. */
export interface Stretch {
  readonly state: CellState;
  /** As the API writes a moment. */
  readonly from: string;
  /** Null: the last cell is in it, which is not over yet. */
  readonly to: string | null;
}

/** The day of a carrier, the oldest first. */
export function stretchesOf(day: Connectivity, name: CarrierName): readonly Stretch[] {
  const { cells } = day.carriers[name];
  const begins = cells.flatMap(({ state }, at) => (cells[at - 1]?.state === state ? [] : [{ state, at }]));
  return begins.map(({ state, at }, index) => {
    const next = begins[index + 1];
    return { state, from: beginOf(day, at), to: next ? beginOf(day, next.at) : null };
  });
}

/**
 * Everything that is wrong, and everything that was in the last 24 hours, in the order of the overview: what goes on,
 * and then what is over, the newest first. Of a node that is silent or hidden the overview leaves out which carrier is
 * down as long as its last round counts; here nothing is left out.
 */
export function allTroublesOf(node: Node, day: Connectivity): readonly Trouble[] {
  const known = troublesOf(node, day);
  const isKnown = (carrier: CarrierName): boolean =>
    known.some(({ what, to }) => to === null && typeof what !== 'string' && what.carrier === carrier);
  const left = day.troubles
    .filter(({ carrier, state, to }) => to === null && node.carriers[carrier].state === state && !isKnown(carrier))
    .map(({ carrier, state, from }): Trouble => ({
      what: { carrier, state },
      from,
      isFromBefore: isFromBefore(day, from),
      to: null,
      isEndKnown: false,
    }));
  const first = known.filter(({ to }) => to === null);
  return [...first, ...left, ...known.slice(first.length)];
}

/** A time of which too little is known to say how the lines were. */
export interface Gap extends Pick<Stretch, 'from' | 'to'> {
  /** Which ones. Null: all that there are. */
  readonly carriers: readonly CarrierName[] | null;
}

/**
 * The gaps, the newest first. A node that says nothing leaves one for every carrier, and that is one gap. The one that
 * began when the node fell silent is not among them: a trouble that goes on says it already, and to the minute.
 */
export function gapsOf(day: Connectivity, troubles: readonly Trouble[]): readonly Gap[] {
  const silent = troubles.find(({ what, to }) => to === null && typeof what === 'string')?.from;
  const isSaid = ({ from, to }: Stretch): boolean =>
    to === null && typeof silent === 'string' && Date.parse(from) > Date.parse(silent) - day.cell_minutes * minute;
  const names = carrierNames.filter((name) => hasDay(day, name));
  const gaps = new Map<string, Gap & { readonly carriers: CarrierName[] }>();
  for (const name of names) {
    for (const stretch of stretchesOf(day, name)) {
      const { state, from, to } = stretch;
      if (state !== 'unknown' || isSaid(stretch)) continue;
      const key = `${from} ${to ?? ''}`;
      const gap = gaps.get(key) ?? { from, to, carriers: [] };
      gap.carriers.push(name);
      gaps.set(key, gap);
    }
  }
  return [...gaps.values()]
    .map((gap) => ({ ...gap, carriers: gap.carriers.length === names.length ? null : gap.carriers }))
    .toSorted((a, b) => Date.parse(b.from) - Date.parse(a.from));
}

/** "yesterday 21:00 to 22:15, too little data", or "08:30 on, China Unicom slow". */
function spoken(
  { from, to }: Pick<Stretch, 'from' | 'to'>,
  what: string,
  now: number,
  { connectivity: words }: Words,
  wording: ComponentWording,
): string {
  return to === null
    ? words.since(whenText(from, now, wording), what)
    : words.over(spanText(from, to, now, wording), what);
}

export function gapText(gap: Gap, now: number, words: Words, wording: ComponentWording): string {
  const { connectivity, carriers } = words;
  const who = gap.carriers ? connectivity.severalCarriers(gap.carriers.map((name) => carriers[name])) : '';
  return spoken(gap, `${who}${connectivity.unknown}`, now, words, wording);
}

/** What all cells of a carrier say, in the order of the day. */
export function dayText(
  day: Connectivity,
  name: CarrierName,
  now: number,
  words: Words,
  wording: ComponentWording,
): string {
  const { carrierOk, carrierSlow, carrierDown, connectivity, carriers } = words;
  const names = { ok: carrierOk, slow: carrierSlow, down: carrierDown, unknown: connectivity.unknown };
  const parts = stretchesOf(day, name).map((stretch) => spoken(stretch, names[stretch.state], now, words, wording));
  return connectivity.whole(carriers[name], parts);
}

/** Where 0, 6, 12 and 18 o'clock are in the day, from 0 for its beginning to 1 for its end. */
export function clockOf(day: Connectivity): readonly { readonly at: number; readonly time: string }[] {
  const { cells } = day.carriers.telecom;
  return cells.flatMap((_, at) => {
    const time = beginOf(day, at).slice(11, 16);
    return /^(00|06|12|18):00$/.test(time) ? [{ at: at / cells.length, time }] : [];
  });
}

/** The share of the rounds says little where less than this was measured, in percent of the day. */
const nearlyAll = 95;

/** How much of the day was measured, where that is not nearly all of it. It is never said to be more than it is. */
export const measuredText = (percent: number, { connectivity }: Words): string | null =>
  percent >= nearlyAll ? null : connectivity.measured(Math.floor(percent));

/** What is seen of a label: two that differ only in letters that are drawn as nothing look the same. */
const lookOf = (label: string): string =>
  label
    .normalize()
    .replaceAll(/[^\P{C}\t-\r]/gu, '')
    .replaceAll(/[\s\p{Z}]+/gu, ' ')
    .trim();

/** A target by its name, and by its address where nothing can be seen of that or another one looks the same. */
export function targetNames(
  targets: readonly { readonly label: string; readonly address: string; readonly port: number }[],
): readonly string[] {
  return targets.map(({ label, address, port }) => {
    const name = isUnseen(label) ? '' : label.trim();
    const isShared = targets.filter((other) => lookOf(other.label) === lookOf(label)).length > 1;
    const place = `${address.includes(':') ? `[${address}]` : address}:${port}`;
    return name === '' || isShared ? `${name} ${place}`.trim() : name;
  });
}
