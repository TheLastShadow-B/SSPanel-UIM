/** The last 24 hours of an open node in its part "连通性", worked out from the rows of the database alone. */
import { sql } from '@panel/db';
import type { Page } from 'playwright';
import { expect } from './expect.ts';
import { fieldOf, nowIn, openNode, plain } from './nodes.ts';
import { measured, when, whenAfter, type MadeUpTrouble } from './open-node.ts';
import type { World } from './world.ts';

const carriers = { telecom: '电信', unicom: '联通', mobile: '移动' } as const;
type Carrier = keyof typeof carriers;
const names = ['telecom', 'unicom', 'mobile'] as const;

/** Something to measure. Its number is unique among all targets, and the made-up data uses none above 1000. */
export interface MadeUpTarget {
  readonly id: number;
  readonly carrier: Carrier;
  readonly label: string;
  /** It came into the group so many minutes ago, and no round before that has it. */
  readonly since?: number;
}

const address = '192.0.2.200';

/** A group with these targets and no others. */
export async function groupOf(world: World, group: number, targets: readonly MadeUpTarget[]): Promise<void> {
  const unit = world.database.unit();
  await unit.deleteFrom('tcp_probe_target').where('group_id', '=', group).execute();
  if (targets.length === 0) return;
  await unit
    .insertInto('tcp_probe_target')
    .values(targets.map(({ id, carrier, label }) => ({ id, carrier, label, ip: address, port: id, group_id: group })))
    .execute();
}

/**
 * This node measures the targets of a group, as `measured` has it. When a carrier is down none of its targets answers,
 * and when it is slow the first one does not, or takes long if it is the only one.
 */
export async function measuresGroup(
  world: World,
  id: number,
  group: number,
  targets: readonly MadeUpTarget[],
  troubles: readonly MadeUpTrouble[],
  more: Pick<NonNullable<Parameters<typeof measured>[3]>, 'lastRound' | 'gaps'> = {},
): Promise<void> {
  await measured(world, id, troubles, {
    ...more,
    resultsOf: (stateOf, ago) =>
      targets.flatMap(({ id: target, carrier, since = Infinity }) => {
        if (ago > since) return [];
        const own = targets.filter((one) => one.carrier === carrier);
        const isFirst = own[0]?.id === target;
        const state = stateOf(carrier);
        const isSlow = state === 'yellow' && own.length === 1;
        const isSilent = state === 'red' || (state === 'yellow' && isFirst && !isSlow);
        const one = isSilent
          ? { latency_ms: null, error: 'timeout' }
          : { latency_ms: isSlow ? 400.4 : 30 + (target % 10), error: null };
        return { target_id: target, carrier, samples: [one, one] };
      }),
  });
  await world.database.unit().updateTable('tcp_probe').set({ group_id: group }).where('node_id', '=', id).execute();
}

type State = 'ok' | 'slow' | 'down' | 'unknown';
const words: Readonly<Record<State, string>> = { ok: '正常', slow: '缓慢', down: '中断', unknown: '数据不足' };
/** How high a cell is for each state, so that they differ without a colour too. */
const heights: Readonly<Record<number, State>> = { 4: 'unknown', 8: 'ok', 20: 'slow', 32: 'down' };

/** What the part has to show of a node. */
interface Shown {
  readonly lines: readonly string[];
  /** What a screen reader hears in place of the cells. */
  readonly bars: readonly string[];
  /** How each of the 96 cells looks, by its height. */
  readonly cells: readonly (readonly string[])[];
  readonly gaps: readonly string[];
  readonly targets: readonly string[];
}

const cellMinutes = 15;
/** A round is too old after three minutes, with as few targets as these groups have. */
const freshMinutes = 3;

const span = (from: number, to: number | undefined, now: number): string => {
  if (to === undefined) return `${when(from, now)} 起`;
  const end = whenAfter(from, to, now);
  return `${when(from, now)} 至${/^\d/.test(end) ? ' ' : ''}${end}`;
};

const percent = (part: number, whole: number): string => `${((part / whole) * 100).toFixed(2)}%`;
const reading = (state: State, latency: number | undefined): string =>
  state === 'down'
    ? '中断'
    : state === 'unknown' || latency === undefined
      ? '无数据'
      : `${state === 'slow' ? '缓慢 ' : ''}${Math.round(latency)} ms`;

/** One round of the database: the minute, and what it says. */
interface Round {
  readonly minute: number;
  readonly states: unknown;
  readonly results: readonly unknown[];
}
const colours: Readonly<Record<string, State>> = { green: 'ok', yellow: 'slow', red: 'down' };
const stateIn = ({ states }: Round, carrier: Carrier): State =>
  colours[String(fieldOf(fieldOf(states, carrier), 'status'))] ?? 'unknown';

/** How each minute of the day was. A round speaks for the time until the next one is due, if it has anything to say. */
function minutesOf(
  rounds: readonly Round[],
  carrier: Carrier,
  now: number,
  says: (round: Round) => boolean,
): ReadonlyMap<number, State> {
  const minutes = new Map<number, State>();
  for (const [index, round] of rounds.entries()) {
    if (!says(round)) continue;
    const lasts = Number(fieldOf(fieldOf(round.states, carrier), 'interval_seconds')) / 60;
    const end = Math.min(round.minute + lasts, rounds[index + 1]?.minute ?? now + 1);
    for (let { minute } = round; minute < end; minute++) minutes.set(minute, stateIn(round, carrier));
  }
  return minutes;
}

/** How much of the day so many minutes are, in words, where it is less than 95 %: with one digit, and from there down. */
function measuredText(minutes: number, whole: number): string | undefined {
  const share = Math.round((minutes / whole) * 1000) / 10;
  if (share >= 95) return undefined;
  return share < 1 ? '只测了不到 1%' : `只测了 ${Math.floor(share)}%`;
}

/** Each quarter of an hour: the worst counts, and good is what is known. */
function cellsOf(
  rounds: readonly Round[],
  carrier: Carrier,
  { begin, now, isTested }: { readonly begin: number; readonly now: number; readonly isTested: boolean },
): readonly State[] {
  const minutes = minutesOf(rounds, carrier, now, () => true);
  return Array.from({ length: 96 }, (_, cell) => {
    const first = begin + cell * cellMinutes;
    const all = Array.from({ length: Math.min(cellMinutes, now + 1 - first) }, (_, at) => minutes.get(first + at));
    if (all.includes('down')) return 'down';
    if (all.includes('slow')) return 'slow';
    const last = rounds.at(-1);
    if (cell === 95) return isTested && last && now - last.minute <= freshMinutes ? stateIn(last, carrier) : 'unknown';
    return all.filter((state) => state === 'ok').length >= 0.8 * all.length ? 'ok' : 'unknown';
  });
}

/** Neighbours that are the same, by the minute in which they begin and end. */
function stretchesOf(cells: readonly State[], begin: number) {
  const found: { state: State; from: number; to: number | undefined }[] = [];
  for (const [index, state] of cells.entries()) {
    const at = begin + index * cellMinutes;
    const last = found.at(-1);
    if (last?.state === state) continue;
    if (last) last.to = at;
    found.push({ state, from: at, to: undefined });
  }
  return found;
}

/** What an eye sees of a label: these signs take no room. */
const lookOf = (label: string): string => plain(label.replaceAll(/[\u200b-\u200f\u2060\ufeff]/g, ''));

async function dayToSee(world: World, id: number): Promise<Shown> {
  const unit = world.database.unit();
  const now = Math.floor(nowIn(world) / 60);
  const begin = (Math.floor(now / cellMinutes) - 95) * cellMinutes;
  const [node, stored, own] = await Promise.all([
    sql<Readonly<Record<'visible' | 'heartbeat' | 'enabled' | 'threshold', number | string>>>`
      SELECT n.type visible, n.node_heartbeat heartbeat, p.enabled, p.threshold_ms threshold
      FROM node n JOIN tcp_probe p ON p.node_id = n.id WHERE n.id = ${id}`.execute(unit),
    sql<{ readonly minute: number; readonly states: string; readonly results: string }>`
      SELECT minute, states, results FROM tcp_probe_round WHERE node_id = ${id} AND minute >= ${begin}
      ORDER BY minute`.execute(unit),
    sql<{ readonly id: number; readonly carrier: Carrier; readonly label: string }>`
      SELECT t.id, t.carrier, t.label FROM tcp_probe_target t JOIN tcp_probe p ON p.group_id = t.group_id
      WHERE p.node_id = ${id} ORDER BY t.id`.execute(unit),
  ]);
  const [settings] = node.rows;
  if (!settings) throw new Error(`node ${id} was never set up to measure`);
  const isOn = Number(settings.enabled) === 1;
  const isHidden = Number(settings.visible) === 0;
  const rounds = stored.rows.map(({ minute, states, results }): Round => {
    const read: unknown = JSON.parse(results);
    return { minute, states: JSON.parse(states), results: Array.isArray(read) ? read : [] };
  });
  const last = rounds.at(-1);
  const newest = isOn && last && now - last.minute <= freshMinutes ? last : undefined;

  const isTested = (carrier: Carrier): boolean => isOn && own.rows.some((one) => one.carrier === carrier);
  const counted = (carrier: Carrier): readonly number[] =>
    rounds
      .map(({ states }) => fieldOf(states, carrier))
      .flatMap((one) => (one ? [Number(fieldOf(one, 'success'))] : []));
  /** So many minutes of the day are over, or have begun. */
  const whole = Math.ceil(nowIn(world) / 60) - begin;
  const measuredOf = (carrier: Carrier, says: (round: Round) => boolean): string | undefined =>
    measuredText(minutesOf(rounds, carrier, now, says).size, whole);
  const ofCarrier = (carrier: Carrier) => measuredOf(carrier, ({ states }) => fieldOf(states, carrier) !== undefined);
  const lines = names.map((carrier) => {
    const successes = counted(carrier);
    const latency = newest && Number(fieldOf(fieldOf(newest.states, carrier), 'latency_ms'));
    const state = newest ? stateIn(newest, carrier) : 'unknown';
    const only = ofCarrier(carrier);
    return [
      carriers[carrier],
      ...(successes.length > 0
        ? [
            `可用率 ${percent(successes.filter((one) => one > 0).length, successes.length)}${only === undefined ? '' : `，${only} 的时间`}`,
          ]
        : []),
      ...(isHidden ? [] : [isTested(carrier) ? reading(state, latency) : '未测']),
    ].join(' ');
  });

  const drawn = names.filter((carrier) => isTested(carrier) || counted(carrier).length > 0);
  const days = drawn.map((carrier) => {
    const cells = cellsOf(rounds, carrier, { begin, now, isTested: isTested(carrier) });
    return { carrier, cells, stretches: stretchesOf(cells, begin) };
  });
  const bars = days.map(({ carrier, stretches }) => {
    const parts = stretches.map(({ state, from, to }) => `${span(from, to, now)}，${words[state]}`);
    return `${carriers[carrier]}最近 24 小时，每格 15 分钟：${parts.join('；')}。`;
  });

  // that the node is silent, or measures nothing any more, is a trouble of its own, which says since when
  const heartbeat = Number(settings.heartbeat);
  const isMeasuring = names.some(isTested);
  const lastRound = isMeasuring && !newest && last ? last.minute * 60 : undefined;
  const silentSince = isHidden ? undefined : nowIn(world) - heartbeat >= 180 ? heartbeat : lastRound;
  const gaps = new Map<string, { readonly from: number; readonly who: Carrier[] }>();
  for (const { carrier, stretches } of days) {
    for (const { state, from, to } of stretches) {
      if (state !== 'unknown') continue;
      if (to === undefined && silentSince !== undefined && (from + cellMinutes) * 60 > silentSince) continue;
      const key = span(from, to, now);
      gaps.set(key, { from, who: [...(gaps.get(key)?.who ?? []), carrier] });
    }
  }
  const gapsToSee = [...gaps]
    .toSorted(([, a], [, b]) => b.from - a.from)
    .map(
      ([time, { who }]) =>
        `${time}，${who.length === drawn.length ? '' : who.map((one) => carriers[one]).join('、')}数据不足`,
    );

  const targets = names.flatMap((carrier) =>
    own.rows
      .filter((one) => one.carrier === carrier)
      .map(({ id: target, label }) => {
        const samplesIn = ({ results }: Round): readonly number[] | undefined => {
          const samples = fieldOf(
            results.find((one) => fieldOf(one, 'target_id') === target),
            'samples',
          );
          return Array.isArray(samples) ? samples.map((one) => Number(fieldOf(one, 'latency_ms') ?? NaN)) : undefined;
        };
        const all = rounds.flatMap((round) => [samplesIn(round) ?? []]).filter((samples) => samples.length > 0);
        const worked = all.filter((samples) => samples.some((one) => !Number.isNaN(one)));
        // both tries of a round are alike here
        const latency = newest && samplesIn(newest)?.[0];
        const state =
          latency === undefined
            ? 'unknown'
            : Number.isNaN(latency)
              ? 'down'
              : latency > Number(settings.threshold)
                ? 'slow'
                : 'ok';
        const only = measuredOf(carrier, (round) => samplesIn(round) !== undefined);
        const share =
          all.length === 0
            ? '–'
            : [
                percent(worked.length, all.length),
                // what is so for the whole carrier stands above
                ...(only === undefined || only === ofCarrier(carrier) ? [] : [only]),
              ].join(' ');
        const isAlone = own.rows.filter((one) => lookOf(one.label) === lookOf(label)).length === 1;
        const place = `${address}:${target}`;
        const name = lookOf(label) === '' ? place : isAlone ? label : `${label} ${place}`;
        // what was measured before a node was hidden says nothing about it now
        return [carriers[carrier], plain(name), share, ...(isHidden ? [] : [reading(state, latency)])].join(' | ');
      }),
  );
  return { lines, bars, cells: days.map(({ cells }) => cells), gaps: gapsToSee, targets: isOn ? targets : [] };
}

async function daySeen(page: Page): Promise<Shown> {
  const open = openNode(page);
  const texts = (all: readonly Element[]): readonly string[] =>
    all.map((one) => [...one.children].map((part) => part.textContent.replaceAll(/\s+/g, ' ').trim()).join(' '));
  const sizes = await open
    .locator('[role="img"]')
    .evaluateAll((all) =>
      all.map((one) => [...one.children].map((cell) => Math.round(cell.getBoundingClientRect().height))),
    );
  const bars = await open.getByRole('img').evaluateAll((all) => all.map((one) => one.getAttribute('aria-label') ?? ''));
  return {
    lines: await open.getByRole('list', { name: '三家线路' }).locator('li > div:first-child').evaluateAll(texts),
    bars,
    cells: sizes.map((one) => one.map((height) => heights[height] ?? `${height} px`)),
    gaps: await open.getByRole('list', { name: '数据不足的时段' }).getByRole('listitem').allTextContents(),
    targets: (
      await open
        .getByRole('table', { name: '测量目标' })
        .locator('tbody tr')
        .evaluateAll((rows) => rows.map((row) => [...row.children].map((cell) => cell.textContent)))
    ).map((row) => row.map(plain).join(' | ')),
  };
}

/** The part shows the day as the rounds in the database have it: every line, cell, gap and target. */
export async function expectDay(page: Page, world: World, id: number): Promise<Shown> {
  let seen: Shown | undefined;
  await expect
    .poll(async () => {
      const wanted = await dayToSee(world, id);
      seen = await daySeen(page);
      const differing = (['lines', 'bars', 'cells', 'gaps', 'targets'] as const).filter(
        (key) => JSON.stringify(wanted[key]) !== JSON.stringify(seen?.[key]),
      );
      return differing.map((key) => JSON.stringify({ [key]: seen?.[key], wanted: wanted[key] }));
    }, `the day of node ${id}`)
    .toEqual([]);
  if (!seen) throw new Error('nothing was looked at');
  return seen;
}
