/** Nodes for the flows, and what the operator has to see of them, worked out from the rows of the database alone. */
import { sql } from '@panel/db';
import type { Page } from 'playwright';
import { expect } from './expect.ts';
import type { Stage } from './flow.ts';
import type { Person } from './person.ts';
import { expectPage, fillIn, signInForm } from './steps.ts';
import type { World } from './world.ts';

/** What a round says about one carrier. */
interface Line {
  readonly state: 'green' | 'yellow' | 'red' | 'gray';
  readonly latency: number | null;
}
export const ok = (latency: number): Line => ({ state: 'green', latency });
export const slow = (latency: number): Line => ({ state: 'yellow', latency });
export const down: Line = { state: 'red', latency: null };

/** One node that a flow makes up. What it does not say is usual: online, visible, without a limit, for everybody. */
export interface MadeUp {
  readonly id: number;
  readonly name: string;
  /** When it checked in last. Null: never. */
  readonly secondsAgo?: number | null;
  /** How many people use it. */
  readonly users?: number;
  /** How the three carriers are reached, in a round of this minute. Without it nothing is measured. */
  readonly lines?: readonly [telecom: Line, unicom: Line, mobile: Line];
  /** It is set up to measure, and no round has come. */
  readonly isSilent?: boolean;
  /** Everything else, as it stands in the table. */
  readonly row?: {
    /** 0: hidden from customers. */
    readonly type?: 0;
    readonly server?: string;
    /** The protocol: 0 is Shadowsocks, 12 VLESS, 14 Trojan. Without it, VLESS. */
    readonly sort?: number;
    readonly node_class?: number;
    readonly node_group?: number;
    readonly node_bandwidth?: bigint;
    readonly node_bandwidth_limit?: bigint;
    readonly country?: string;
    /** The settings of the protocol, as text. */
    readonly custom_config?: string;
    /** Where the address led to. */
    readonly ipv4?: string;
    readonly ipv6?: string;
  };
}

export const gigabyte = 1024n ** 3n;
const carriers = ['telecom', 'unicom', 'mobile'] as const;
/** What a node leaves in the database. The targets that it measures are those of the made-up data. */
const tables = ['node', 'tcp_probe', 'tcp_probe_round', 'online_log'] as const;
const kept = (table: string) => sql.table(`kept_${table}`);

/** The time in this world, in seconds. */
export const nowIn = (world: World): number => Math.floor((Date.now() + world.ahead()) / 1000);

/** The databases whose own nodes were put aside before the first flow changed them. */
const putAside = new WeakSet<World>();

async function empty(world: World): Promise<void> {
  const unit = world.database.unit();
  for (const table of tables) {
    if (!putAside.has(world)) await sql`CREATE TABLE ${kept(table)} AS SELECT * FROM ${sql.table(table)}`.execute(unit);
    await sql`DELETE FROM ${sql.table(table)}`.execute(unit);
  }
  putAside.add(world);
}

/** The nodes of the made-up data, as they were before any flow. */
export async function usualNodes(world: World): Promise<void> {
  await empty(world);
  for (const table of tables) {
    await sql`INSERT INTO ${sql.table(table)} SELECT * FROM ${kept(table)}`.execute(world.database.unit());
  }
}

/** These nodes and no others. */
export async function onlyNodes(world: World, nodes: readonly MadeUp[]): Promise<void> {
  await empty(world);
  await addNodes(world, nodes);
}

export async function addNodes(world: World, nodes: readonly MadeUp[]): Promise<void> {
  const now = nowIn(world);
  const unit = world.database.unit();
  for (const { id, name, secondsAgo = 20, users = 0, lines, isSilent = false, row } of nodes) {
    await unit
      .insertInto('node')
      .values({
        id: String(id),
        name,
        type: 1,
        server: `n${id}.example.com`,
        custom_config: '{}',
        sort: 12,
        node_class: 0,
        node_group: 0,
        node_heartbeat: secondsAgo === null ? 0 : now - secondsAgo,
        country: '',
        // no two nodes have the same one
        password: `made-up-${id}`,
        ...row,
      })
      .execute();
    if (users > 0) {
      const seen = Array.from({ length: users }, (_, index) => ({
        user_id: String(index + 1),
        ip: `2001:db8:1::${id}:${index + 1}`,
        node_id: id,
        first_time: now - 30,
        last_time: now - 10,
      }));
      await unit.insertInto('online_log').values(seen).execute();
    }
    if (lines || isSilent) {
      await unit.insertInto('tcp_probe').values({ node_id: id, enabled: 1, threshold_ms: 250, group_id: 1 }).execute();
    }
    if (lines) {
      const states = lines.map(({ state, latency }, index) => [
        carriers[index],
        {
          raw: state,
          status: state,
          streak: 3,
          success: latency === null ? 0 : 10,
          attempts: 10,
          latency_ms: latency,
          targets: 1,
          interval_seconds: 60,
        },
      ]);
      await unit
        .insertInto('tcp_probe_round')
        .values({
          node_id: id,
          minute: Math.floor(now / 60),
          measured_at: now - 10,
          config_hash: 'x',
          results: '[]',
          states: JSON.stringify(Object.fromEntries(states)),
        })
        .execute();
    }
  }
}

/** These nodes ask the panel for their customers now, so they are online. */
export async function checkIn(world: World, ...ids: readonly number[]): Promise<void> {
  const unit = world.database.unit();
  await unit
    .updateTable('node')
    .set({ node_heartbeat: nowIn(world) })
    .where('id', 'in', ids.map(String))
    .execute();
}

/** These nodes were last heard of so many seconds ago, as if they had stopped then. */
export async function fellSilent(world: World, seconds: number, ...ids: readonly number[]): Promise<void> {
  const unit = world.database.unit();
  await unit
    .updateTable('node')
    .set({ node_heartbeat: nowIn(world) - seconds })
    .where('id', 'in', ids.map(String))
    .execute();
}

/** An operator hides these nodes from customers, or shows them again. */
export async function setVisible(world: World, isVisible: boolean, ...ids: readonly number[]): Promise<void> {
  const unit = world.database.unit();
  await unit
    .updateTable('node')
    .set({ type: isVisible ? 1 : 0 })
    .where('id', 'in', ids.map(String))
    .execute();
}

export async function deleteNode(world: World, id: number): Promise<void> {
  await world.database.unit().deleteFrom('node').where('id', '=', String(id)).execute();
}

/** What the page has to say about a node. */
export interface Seen {
  readonly id: string;
  readonly name: string;
  readonly state: string;
  /** Only on a wide screen: the three carriers, the traffic, and its limit. */
  readonly lines?: readonly string[];
  readonly traffic?: string;
  readonly limit?: string;
  readonly users: string;
}

export const fieldOf = (value: unknown, name: string): unknown =>
  typeof value === 'object' && value !== null ? Reflect.get(value, name) : undefined;
export const plain = (text: string): string => text.replaceAll(/\s+/g, ' ').trim();
/** There is nothing in it that leaves a trace on paper. */
const isBlank = (text: string): boolean => !/[\p{L}\p{M}\p{N}\p{P}\p{S}]/u.test(text);
const inOrder = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });

function amount(bytes: bigint): string {
  const gigabytes = Number(bytes) / 1024 ** 3;
  return gigabytes < 1024 ? `${gigabytes.toFixed(2)} GB` : `${(gigabytes / 1024).toFixed(2)} TB`;
}

/**
 * All nodes as the list has to show them, in its order: the worst first and the hidden ones last, then by name. It reads
 * the tables itself and uses nothing of the panel, so that a wrong answer of the API is seen too.
 */
export async function nodesToSee(world: World, { isPhone }: Stage['size']): Promise<readonly Seen[]> {
  const now = nowIn(world);
  const unit = world.database.unit();
  const { rows } = await sql<Record<string, string | null>>`
    SELECT CAST(n.id AS CHAR) id, n.name, CAST(n.type AS CHAR) type, CAST(n.node_heartbeat AS CHAR) heartbeat,
      CAST(n.node_bandwidth AS CHAR) used, CAST(n.node_bandwidth_limit AS CHAR) most, CAST(p.enabled AS CHAR) enabled,
      (SELECT GROUP_CONCAT(DISTINCT t.carrier) FROM tcp_probe_target t WHERE t.group_id = p.group_id) targets,
      (SELECT CAST(COUNT(DISTINCT o.user_id) AS CHAR) FROM online_log o
        WHERE o.node_id = n.id AND o.last_time > ${now - 90}) users,
      (SELECT r.states FROM tcp_probe_round r WHERE r.node_id = n.id AND r.measured_at >= ${now - 180}
        ORDER BY r.measured_at DESC LIMIT 1) states
    FROM node n LEFT JOIN tcp_probe p ON p.node_id = n.id`.execute(unit);
  const found = rows.map((row) => {
    const name = plain(row['name'] ?? '');
    const isShared = rows.filter((other) => plain(other['name'] ?? '') === name).length > 1;
    const isHidden = row['type'] === '0';
    const isMeasuring = row['enabled'] === '1' && row['targets'] !== null;
    const states: unknown = JSON.parse(row['states'] ?? '{}');
    const lines = carriers.map((carrier) => {
      if (isHidden) return '–';
      if (!isMeasuring || !(row['targets'] ?? '').split(',').includes(carrier)) return '未测';
      const line = fieldOf(states, carrier);
      const status = fieldOf(line, 'status');
      if (status === 'red') return '中断';
      if (status !== 'green' && status !== 'yellow') return '无数据';
      return `${status === 'yellow' ? '缓慢' : ''}${Math.round(Number(fieldOf(line, 'latency_ms')))} ms`;
    });
    const silence = now - Number(row['heartbeat']);
    const [used, most] = [BigInt(row['used'] ?? 0), BigInt(row['most'] ?? 0)];
    const about = (text: string): string => {
      const names = ['电信', '联通', '移动'].filter((_, index) => lines[index]?.startsWith(text));
      return `${names.length === 1 ? names.join('') : '线路'}${text}`;
    };
    // the first that holds, with its place in the order
    const judgements: readonly (readonly [holds: boolean, rank: number, word: string])[] = [
      [isHidden, 8, '已隐藏'],
      [row['heartbeat'] === '0', 1, '从未上线'],
      [silence >= 600, 0, '离线'],
      [silence >= 180, 2, '上报中断'],
      [most > 0n && used >= most, 3, '流量用尽'],
      [lines.includes('中断'), 4, about('中断')],
      [lines.some((line) => line.startsWith('缓慢')), 5, about('缓慢')],
      [isMeasuring && row['states'] === null, 6, '暂无测量'],
    ];
    const [, rank, state] = judgements.find(([holds]) => holds) ?? [true, 7, '正常'];
    const id = row['id'] ?? '';
    const seen: Seen = {
      id,
      name: isBlank(name) ? `未命名 #${id}` : isShared ? `${name} #${id}` : name,
      state,
      users: isPhone ? `${row['users'] ?? ''} 人` : (row['users'] ?? ''),
      ...(!isPhone && { lines, traffic: amount(used), limit: most === 0n ? '不限' : amount(most) }),
    };
    return { rank, seen };
  });
  return found
    .toSorted((a, b) => a.rank - b.rank || inOrder.compare(a.seen.name, b.seen.name) || +a.seen.id - +b.seen.id)
    .map(({ seen }) => seen);
}

/** Every row of the list, also those that are only on the page while somebody scrolls to them. */
export async function nodesSeen(page: Page): Promise<readonly Seen[]> {
  const rows = await page.evaluate<readonly Seen[]>(`(async () => {
    const plain = (element) => (element?.textContent ?? '').replaceAll(/\\s+/g, ' ').trim();
    const rows = new Map();
    const before = scrollY;
    const wait = async () => {
      for (let frame = 0; frame < 3; frame++) await new Promise(requestAnimationFrame);
    };
    for (let top = 0; ; top += innerHeight / 2) {
      scrollTo(0, top);
      await wait();
      for (const row of document.querySelectorAll('[data-row]')) {
        const name = plain(row.querySelector('bdi'));
        const state = plain(row.querySelector('[data-slot="state"]'));
        const cells = [...row.querySelectorAll('td')].map(plain);
        const [, telecom, unicom, mobile, users, traffic, limit] = cells;
        rows.set(Number(row.dataset.index), {
          id: row.dataset.row,
          name,
          state,
          ...(cells.length > 0
            ? { users, lines: [telecom, unicom, mobile], traffic, limit }
            : { users: plain(row.querySelector('button').lastElementChild) }),
        });
      }
      if (top + innerHeight >= document.documentElement.scrollHeight) break;
    }
    scrollTo(0, before);
    await wait();
    return [...rows].sort(([a], [b]) => a - b).map(([, row]) => row);
  })()`);
  return rows;
}

/** The list shows exactly the nodes that are in the database, as they are, in the right order. */
export async function expectAllNodes(page: Page, { world, size }: Pick<Stage, 'world' | 'size'>): Promise<void> {
  await expect
    .poll(async () => {
      const [seen, wanted] = [await nodesSeen(page), await nodesToSee(world, size)];
      return wanted.length === seen.length &&
        wanted.every((one, place) => JSON.stringify(one, keys) === JSON.stringify(seen[place], keys))
        ? 'as in the database'
        : { seen: differing(seen, wanted), wanted: differing(wanted, seen) };
    })
    .toBe('as in the database');
}
/** The same fields in the same order, so that two texts can be compared. */
const keys = ['id', 'name', 'state', 'lines', 'traffic', 'limit', 'users'];
/** The first rows that are not the same in the other list. */
const differing = (rows: readonly Seen[], others: readonly Seen[]): readonly string[] =>
  rows
    .filter((row, place) => JSON.stringify(row, keys) !== JSON.stringify(others[place], keys))
    .slice(0, 3)
    .map((row) => JSON.stringify(row, keys));

/** The names in the order in which the window shows them, without scrolling. */
export const namesNow = (page: Page): Promise<string[]> => page.locator('[data-row] bdi').allTextContents();
export const row = (page: Page, id: number) => page.locator(`[data-row="${id}"]`);
export const opener = (page: Page, id: number) => row(page, id).locator('[data-control="open"]');
/** On a phone the filters and the order are behind this button. It says how many of them are in use. */
export const toolsButton = (page: Page) => page.getByRole('button', { name: /^筛选和排序/ });
/** What is open beside the list, or over it on a phone. */
export const openNode = (page: Page) => page.locator('[data-slot="side-panel"]');

/** Somebody who runs the panel, at the list of nodes. */
export async function atTheNodes(
  { person, account, world }: Stage,
  {
    isRemembered = false,
  }: { /** Without it the session ends an hour after the last question. */ readonly isRemembered?: boolean } = {},
): Promise<{ readonly operator: Person; readonly page: Page; readonly login: Awaited<ReturnType<Stage['account']>> }> {
  const [operator, login] = [await person(), await account({ operator: true })];
  // the timers of this browser go off when a flow says so, and otherwise as usual
  await operator.browser.clock.install({ time: Date.now() + world.ahead() });
  const page = await operator.open('/admin/nodes');
  await fillIn(page, login);
  if (isRemembered) await signInForm(page).remember.click();
  await signInForm(page).button.click();
  await expectPage(page, '节点');
  return { operator, page, login };
}

/**
 * So many seconds later, for the panel and for this browser. A timer that is due goes off once. The page counts the time
 * to its next question from the last answer, so that one has to be there before, and this ends when the next one is.
 */
export async function later(
  { world }: Stage,
  person: Person,
  seconds: number,
  {
    meanwhile,
    isKept = false,
  }: {
    /** What happens in that time, before the page asks. */
    readonly meanwhile?: () => Promise<void>;
    /** The flow keeps a question of the page, so no answer can come. */
    readonly isKept?: boolean;
  } = {},
): Promise<void> {
  if (!isKept) await person.hasAnswers();
  world.pass(seconds * 1000);
  await meanwhile?.();
  await person.browser.clock.fastForward(seconds * 1000);
  if (!isKept) await person.hasAnswers();
}

/**
 * A finger comes down here, slides a little as a thumb does when somebody reads on, and is lifted. Nothing is pressed.
 */
export async function touch(page: Page, { x, y }: { readonly x: number; readonly y: number }): Promise<void> {
  const devtools = await page.context().newCDPSession(page);
  for (const [type, touchPoints] of [
    ['touchStart', [{ x, y }]],
    ['touchMove', [{ x, y: y + 25 }]],
    ['touchEnd', []],
  ] as const) {
    await devtools.send('Input.dispatchTouchEvent', { type, touchPoints: [...touchPoints] });
  }
  await devtools.detach();
}

/** Somebody looks at something else, or comes back to this page. */
export const lookAway = (page: Page, isAway = true): Promise<unknown> =>
  page.evaluate(`(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: '${isAway ? 'hidden' : 'visible'}' });
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
  })()`);

export const statusRequest = 'GET /api/v1/admin/nodes/status';
export const listRequest = 'GET /api/v1/admin/nodes';
