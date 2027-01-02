/** One node that is open beside the list, and what has to be seen of it, worked out from the rows of the database alone. */
import { sql } from '@panel/db';
import type { Page } from 'playwright';
import { expect } from './expect.ts';
import { fieldOf, nodesToSee, nowIn, openNode, opener, plain } from './nodes.ts';
import type { Person } from './person.ts';
import { count, keepsRequests } from './steps.ts';
import type { World } from './world.ts';

/** Everything about one node. */
export const wholeRequest = (id: number): string => `GET /api/v1/admin/nodes/${id}`;
/** Its last 24 hours. */
export const dayRequest = (id: number): string => `${wholeRequest(id)}/connectivity`;

/** Somebody presses a node in the list and stays there, until all that the page asks about it has come. */
export async function openAndStay(person: Person, page: Page, id: number): Promise<void> {
  await opener(page, id).click();
  await hasNode(person, id);
}

/** The page asks for the last 24 hours only when somebody stays, so that question comes a moment after the other. */
export async function hasNode(person: Person, id: number): Promise<void> {
  await expect.poll(() => count(person, dayRequest(id)), `the last 24 hours of ${id} are asked for`).toBeGreaterThan(0);
  await person.hasAnswers();
}

/** The panel refuses to say this about a node, such as "1/connectivity", so many times or until the route is taken away. */
export async function refuse(page: Page, path: string, status: 500 | 503, times?: number): Promise<void> {
  await page.route(
    `**/api/v1/admin/nodes/${path}`,
    (route) =>
      route.fulfill({
        status,
        contentType: 'application/problem+json',
        ...(status === 503 && { headers: { 'retry-after': '20' } }),
        body: JSON.stringify({
          ...{ type: 'about:blank', title: '', status, request_id: null },
          code: status === 503 ? 'unavailable' : 'internal_error',
        }),
      }),
    times === undefined ? {} : { times },
  );
  await keepsRequests(page);
}

export const part = (page: Page, name: string) => openNode(page).getByRole('tab', { name, exact: true });
/** What scrolls in the open node. */
export const contentOf = (page: Page) => openNode(page).locator('[data-slot="side-panel-content"]');

/** A moment as the panel writes it in its own zone, which has no summer time: "2026-03-01 09:30:00". */
export const fullTimeOf = (seconds: number): string =>
  new Date((seconds + 8 * 3600) * 1000).toISOString().slice(0, 19).replace('T', ' ');

/** The names of the values and the values themselves, such as "限速: 1000 Mbps". The last check-in is the full time. */
export const factsSeen = (page: Page): Promise<readonly string[]> =>
  openNode(page)
    .locator('dl > div')
    .evaluateAll((rows) =>
      rows.map((row) => {
        const [name, value] = [row.querySelector('dt'), row.querySelector('dd')];
        const text = value?.querySelector('button')?.title ?? value?.innerText ?? '';
        return `${name?.textContent ?? ''}: ${text.replaceAll(/\s+/g, ' ').trim()}`;
      }),
    );

const protocols: Readonly<Record<string, string>> = {
  0: 'Shadowsocks',
  1: 'Shadowsocks 2022',
  2: 'TUIC',
  3: 'WireGuard',
  11: 'VMess',
  12: 'VLESS',
  14: 'Trojan',
  15: 'Hysteria2',
};
/** What the nodes of the flows and of the made-up data are recognised by. */
const places: readonly (readonly [sign: RegExp, country: string])[] = [
  [/香港/, '香港'],
  [/東京|东京/, '日本'],
  [/台北/, '台湾'],
  [/Singapore/, '新加坡'],
  [/首尔/, '韩国'],
  [/Los Angeles/, '美国'],
  // two letters for themselves are the code of a country
  [/\bin\b/i, '印度'],
];
const codes: Readonly<Record<string, string>> = {
  HK: '香港',
  JP: '日本',
  SG: '新加坡',
  KR: '韩国',
  US: '美国',
  DE: '德国',
};

/** What the traffic counts in this hour, by the settings in the column, and what else has to be said about them. */
function rateOf(row: Readonly<Record<string, string | null>>, hour: number): string {
  if (row['dynamic'] === '0') return `${Number(row['rate'])} 倍`;
  let settings: unknown;
  try {
    settings = JSON.parse(row['hours'] ?? '');
  } catch {
    settings = null;
  }
  if (
    typeof settings !== 'object' ||
    settings === null ||
    Array.isArray(settings) ||
    Object.keys(settings).length === 0
  ) {
    // what is missing counts as 0, the rates and the hours, so this is the rate all day
    return '0 倍 时段设置读不出来，没有使用';
  }
  const setting = (name: string): number => Number(fieldOf(settings, name));
  const [most, least] = [setting('max_rate'), setting('min_rate')];
  const [mostAt, leastAt] = [Math.trunc(setting('max_rate_time')), Math.trunc(setting('min_rate_time'))];
  const hours = `${leastAt} 点最低 ${least} 倍，${mostAt} 点最高 ${most} 倍`;
  const isRate = (one: number): boolean => one >= 0 && one <= 999;
  const isHour = (one: number): boolean => one >= 0 && one <= 24;
  if (![most, least].every(isRate) || ![mostAt, leastAt].every(isHour) || leastAt > mostAt) {
    return `1 倍 时段设置有误，没有使用：${hours}`;
  }
  const isLine = row['curve'] === '1';
  const text = (rate: number): string => `${Number(rate.toFixed(2))} 倍 ${hours}，${isLine ? '匀速变化' : '曲线变化'}`;
  if (hour === mostAt || mostAt === leastAt) return text(most);
  if (hour === leastAt) return text(least);
  // before the lowest it still falls from the evening before, and after the highest it falls to the next one
  const at = hour < leastAt ? hour + 24 : hour;
  const from = at > mostAt ? leastAt + 24 : leastAt;
  return isLine
    ? text(least + ((most - least) * (at - from)) / (mostAt - from))
    : text(least + (most - least) / (1 + Math.exp((at < mostAt ? -0.7 : 1.3) * (at - (mostAt + from) / 2))));
}

/** What the overview has to show of every node, by its number, in its order. */
export async function factsToSee(world: World): Promise<ReadonlyMap<string, readonly string[]>> {
  const [{ rows }, listed] = await Promise.all([
    sql<Record<string, string | null>>`
      SELECT CAST(id AS CHAR) id, name, server, country, CAST(sort AS CHAR) sort, CAST(node_class AS CHAR) level,
        CAST(node_group AS CHAR) node_group, CAST(node_speedlimit AS CHAR) speed,
        CAST(bandwidthlimit_resetday AS CHAR) reset, CAST(node_heartbeat AS CHAR) heartbeat,
        CAST(traffic_rate AS CHAR) rate, CAST(is_dynamic_rate AS CHAR) dynamic,
        CAST(dynamic_rate_type AS CHAR) curve, dynamic_rate_config hours
      FROM node`.execute(world.database.unit()),
    nodesToSee(world, { width: 1440, height: 900, isPhone: false }),
  ]);
  const hour = new Date((nowIn(world) + 8 * 3600) * 1000).getUTCHours();
  return new Map(
    rows.map((row) => {
      const id = row['id'] ?? '';
      const { lines = [], traffic = '', limit = '', users } = listed.find((one) => one.id === id) ?? { users: '' };
      const value = (name: string): string => plain(row[name] ?? '');
      const code = value('country').toUpperCase();
      const known = places.find(([sign]) => sign.test(value('name')))?.[1];
      const isHidden = lines.includes('–');
      const reset = Number(value('reset'));
      return [
        id,
        [
          `最后上报: ${value('heartbeat') === '0' ? '从未' : fullTimeOf(Number(value('heartbeat')))}`,
          `人数: ${users} 人`,
          `流量: ${traffic}`,
          `限额: ${limit}`,
          ...(isHidden
            ? []
            : lines.every((line) => line === '未测')
              ? ['线路: 未测']
              : ['电信', '联通', '移动'].map((name, at) => `${name}: ${(lines[at] ?? '').replace(/^缓慢/, '缓慢 ')}`)),
          `流量清零: ${reset === 0 ? '不自动清零' : reset > 31 ? `设置有误：没有 ${reset} 日，不会清零` : `每月 ${reset} 日`}`,
          `倍率: ${rateOf(row, hour)}`,
          `限速: ${value('speed') === '0' ? '不限' : `${value('speed')} Mbps`}`,
          `等级: ${value('level')}`,
          `分组: ${value('node_group') === '0' ? '所有分组' : value('node_group')}`,
          `地区: ${code !== '' ? `${codes[code] ?? code}，手动填写` : known === undefined ? '未标明' : `${known}，从名称识别`}`,
          `协议: ${protocols[value('sort')] ?? `未知协议，编号 ${value('sort')}`}`,
          `地址: ${value('server') === '' ? '未填写' : value('server')}`,
        ],
      ];
    }),
  );
}

const carriers = { telecom: '电信', unicom: '联通', mobile: '移动' } as const;
type Carrier = keyof typeof carriers;

/** A time in which a carrier was down or slow, by how many minutes ago it began and ended. */
export interface MadeUpTrouble {
  readonly carrier: Carrier;
  readonly state: 'red' | 'yellow';
  readonly from: number;
  /** Without it, it goes on. */
  readonly to?: number;
}

/** How long a round of these nodes takes, as with many targets. A day has fewer of them then. */
const roundMinutes = 5;

/**
 * This node has measured for more than a day, each time when the clock showed five minutes more, and all was well but
 * for this. One more round came so many minutes ago and was the last. What was there of it before is gone.
 */
export async function measured(
  world: World,
  id: number,
  troubles: readonly MadeUpTrouble[],
  {
    lastRound = 0,
    gaps = [],
    resultsOf = () => [],
  }: {
    readonly lastRound?: number;
    /** When it measured nothing, by how many minutes ago that began and ended. */
    readonly gaps?: readonly { readonly from: number; readonly to: number }[];
    /** What such a round found out about each target, by how the carriers were then. */
    readonly resultsOf?: (stateOf: (carrier: string) => 'red' | 'yellow' | 'green', ago: number) => readonly object[];
  } = {},
): Promise<void> {
  const unit = world.database.unit();
  const now = Math.floor(nowIn(world) / 60);
  await unit.deleteFrom('tcp_probe').where('node_id', '=', id).execute();
  await unit.deleteFrom('tcp_probe_round').where('node_id', '=', id).execute();
  await unit.insertInto('tcp_probe').values({ node_id: id, enabled: 1, threshold_ms: 250, group_id: 1 }).execute();
  const last = now - lastRound;
  const before = Array.from(
    { length: (25 * 60) / roundMinutes },
    (_, index) => (Math.ceil(last / roundMinutes) - 1 - index) * roundMinutes,
  ).filter((minute) => !gaps.some(({ from, to }) => now - minute <= from && now - minute > to));
  await unit
    .insertInto('tcp_probe_round')
    .values(
      [last, ...before].map((minute) => {
        const ago = now - minute;
        const stateOf = (name: string) =>
          troubles.find(({ carrier, from, to = -1 }) => carrier === name && ago <= from && ago > to)?.state ?? 'green';
        const states = Object.keys(carriers).map((name) => {
          const state = stateOf(name);
          const latency = { red: null, yellow: 400.4, green: 40 }[state];
          return [
            name,
            {
              ...{ raw: state, status: state, streak: 3, success: latency === null ? 0 : 10, attempts: 10 },
              ...{ latency_ms: latency, targets: 1, interval_seconds: roundMinutes * 60 },
            },
          ];
        });
        return {
          node_id: id,
          minute,
          measured_at: minute * 60,
          config_hash: 'x',
          results: JSON.stringify(resultsOf(stateOf, ago)),
          states: JSON.stringify(Object.fromEntries(states)),
        };
      }),
    )
    .execute();
}

/** These nodes have measured once more, now, and found everything as it was the last time. */
export async function measuredAgain(world: World, ...ids: readonly number[]): Promise<void> {
  const now = Math.floor(nowIn(world) / 60);
  const unit = world.database.unit();
  for (const id of ids) {
    await sql`
      INSERT IGNORE INTO tcp_probe_round (node_id, minute, measured_at, config_hash, results, states)
      SELECT node_id, ${now}, ${now * 60}, config_hash, results, states FROM tcp_probe_round
      WHERE node_id = ${id} ORDER BY minute DESC LIMIT 1`.execute(unit);
  }
}

export const clock = (minute: number): string => fullTimeOf(minute * 60).slice(11, 16);
export const dayOf = (minute: number): number => Math.floor((minute * 60 + 8 * 3600) / 86_400);

/** A time of the last two days, as briefly as it is clear. */
export const when = (minute: number, now: number): string =>
  `${{ 0: '', 1: '昨天 ' }[dayOf(now) - dayOf(minute)] ?? '更早 '}${clock(minute)}`;
/** When something was that began at another time, which stands before it. */
export const whenAfter = (from: number, minute: number, now: number): string =>
  dayOf(from) === dayOf(minute)
    ? clock(minute)
    : dayOf(minute) === dayOf(now)
      ? `今天 ${clock(minute)}`
      : when(minute, now);
function length(minutes: number): string {
  if (minutes < 1) return '不到 1 分钟';
  const [hours, rest] = [Math.floor(minutes / 60), minutes % 60];
  if (minutes < 120) return `${minutes} 分钟`;
  return rest === 0 ? `${hours} 小时` : `${hours} 小时 ${rest} 分钟`;
}

/** A sentence about a trouble, and whether it stands out, steps back, or does neither. */
interface Line {
  readonly text: string;
  readonly look: 'strong, dark' | 'plain, pale' | 'plain, dark';
}

/** What was wrong with the carriers of a node in the last 24 hours and does not go on, the newest first. */
async function linesOver(world: World, id: number): Promise<readonly Line[]> {
  const all = (await troublesOf(world, id)).toSorted((a, b) => b.from - a.from);
  return all.flatMap(({ name, from, to, isFromBefore, isEndKnown, now }): Line[] => {
    if (to === undefined) return [];
    const end = whenAfter(from, to, now);
    if (!isEndKnown) {
      const begin = `${when(from, now)} ${isFromBefore ? '之前开始' : '起'}`;
      const last = from === to && !isFromBefore ? '之后' : `${end} 后`;
      return [{ text: `${begin}，${name}，${last}没有测量`, look: 'plain, dark' }];
    }
    const took = `${isFromBefore ? '超过 ' : ''}${length(to - from)}`;
    const span = `${when(from, now)} 至${/^\d/.test(end) ? ' ' : ''}${end}`;
    return [{ text: `${span}，${name}，${took}`, look: 'plain, pale' }];
  });
}

/** What goes on, those that are down before those that are slow, and the carriers in their order. */
async function linesNow(world: World, id: number): Promise<readonly Line[]> {
  return (await troublesOf(world, id))
    .filter(({ to }) => to === undefined)
    .toSorted((a, b) => Number(b.state === 'red') - Number(a.state === 'red'))
    .map(({ name, from, isFromBefore, now }): Line => {
      const took = length(now - from);
      const text = isFromBefore
        ? `${when(from, now)} 之前开始，${name}，超过 ${took}`
        : `${when(from, now)} 起，${name}，${now > from ? '已 ' : ''}${took}`;
      return { text, look: 'strong, dark' };
    });
}

/**
 * When a carrier was down or slow, piece by piece. A piece goes on while its last round counts. Otherwise it ended when
 * the next round said something else of the carrier, if that came before the third one was missing. If not, nobody knows
 * when.
 */
async function troublesOf(world: World, id: number) {
  const unit = world.database.unit();
  const now = Math.floor(nowIn(world) / 60);
  // with the quarter of an hour that is not over yet there are 24 hours
  const begin = (Math.floor(now / 15) - 95) * 15;
  const [stored, own] = await Promise.all([
    sql<{ readonly minute: number; readonly measured: number; readonly states: string }>`
      SELECT minute, measured_at measured, states FROM tcp_probe_round WHERE node_id = ${id} AND minute >= ${begin}
      ORDER BY minute`.execute(unit),
    sql<Readonly<Record<'enabled' | 'targets', number | string>>>`
      SELECT p.enabled, (SELECT COUNT(*) FROM tcp_probe_target t WHERE t.group_id = p.group_id) targets
      FROM tcp_probe p WHERE p.node_id = ${id}`.execute(unit),
  ]);
  const [setUp] = own.rows;
  const rounds = stored.rows.map((row) => ({ ...row, states: JSON.parse(row.states) as unknown }));
  // six targets are measured at once and take 22 seconds, and a round counts until the third one after it is missing
  const every = Math.ceil((Math.ceil(Number(setUp?.targets ?? 0) / 6) * 22 + 15) / 60) * 60;
  const isFresh = Number(setUp?.enabled ?? 0) === 1 && nowIn(world) - (stored.rows.at(-1)?.measured ?? 0) <= 3 * every;
  return Object.entries(carriers).flatMap(([carrier, word]) => {
    const pieces: { state: string; from: number; to: number | undefined; isEndKnown: boolean }[] = [];
    const own = rounds.filter(({ states }) => fieldOf(states, carrier) !== undefined);
    for (const [index, { minute, measured, states }] of own.entries()) {
      const said = fieldOf(states, carrier);
      const state = String(fieldOf(said, 'status'));
      if (state !== 'red' && state !== 'yellow') continue;
      const next = own[index + 1];
      const isEndKnown =
        next !== undefined && next.measured - measured <= 3 * Number(fieldOf(said, 'interval_seconds'));
      const isNewest = minute === rounds.at(-1)?.minute;
      const to = isEndKnown ? next.minute : isNewest && isFresh ? undefined : minute;
      const last = pieces.at(-1);
      if (last?.state === state && last.isEndKnown && last.to === minute) Object.assign(last, { to, isEndKnown });
      else pieces.push({ state, from: minute, to, isEndKnown });
    }
    return pieces.map((piece) => ({
      ...piece,
      now,
      name: `${word}${piece.state === 'red' ? '中断' : '缓慢'}`,
      // nobody knows what was before the first round of the 24 hours
      isFromBefore: piece.from === begin,
    }));
  });
}

/** What the open node says is wrong or was, line by line. */
export const troublesSeen = (page: Page): Promise<string[]> =>
  openNode(page).getByRole('list', { name: '异常记录' }).getByRole('listitem').allTextContents();

/** How each of them looks: by its weight, and by whether it is as dark as the rest of the node. */
const looksSeen = (page: Page): Promise<string[]> =>
  openNode(page)
    .getByRole('list', { name: '异常记录' })
    .getByRole('listitem')
    .evaluateAll((all) =>
      all.map((one) => {
        const [own, rest] = [getComputedStyle(one), getComputedStyle(one.closest('[data-slot="side-panel"]') ?? one)];
        return `${Number(own.fontWeight) > Number(rest.fontWeight) ? 'strong' : 'plain'}, ${own.color === rest.color ? 'dark' : 'pale'}`;
      }),
    );

/**
 * The open node says what goes on and what is over, as the rounds in the database have it, and of that only so many.
 * How long something has gone on changes with every minute, so both are looked at together. Whatever is said first of a
 * node that is silent is given.
 */
export async function expectTroubles(
  page: Page,
  world: World,
  id: number,
  { most = Infinity, first }: { readonly most?: number; readonly first?: RegExp } = {},
): Promise<void> {
  await expect
    .poll(async () => {
      const lines = [...(await linesNow(world, id)), ...(await linesOver(world, id)).slice(0, most)];
      const [texts, looks] = [await troublesSeen(page), await looksSeen(page)];
      const seen = texts.map((text, index) => `${looks[index] ?? ''}: ${text}`);
      const isSaidFirst = first?.test(texts[0] ?? '') && looks[0] === 'strong, dark';
      const wanted = [
        ...(first ? [isSaidFirst ? seen[0] : `strong, dark: ${String(first)}`] : []),
        ...lines.map(({ text, look }) => `${look}: ${text}`),
      ];
      return JSON.stringify(seen) === JSON.stringify(wanted) ? 'as in the database' : { seen, wanted };
    }, `what was wrong with node ${id}`)
    .toBe('as in the database');
}
