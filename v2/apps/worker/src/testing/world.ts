import { countAttempt, fixedClock, type Counted, type FixedClock, type Step } from '@panel/core';
import { openDatabase, type Database, type DatabaseOptions, type Unit } from '@panel/db';
import { createLog } from '@panel/program';
import { createWorker, type Worker } from '../worker.ts';
import { chat, TelegramStandIn, token } from './telegram.ts';

/** How far a connection of this watcher to this node through this entry gets. */
export type Path = (way: { readonly watcher: number; readonly node: number; readonly entry: string }) => Step;

export interface WatcherOf {
  readonly id: number;
  readonly name: string;
  readonly inChina: boolean;
  /** It says nothing to anybody. */
  silent?: boolean;
}

export interface NodeOf {
  readonly id: number;
  readonly name: string;
  readonly entries: readonly string[];
  hidden?: boolean;
  /** It does not ask for its customers any more. */
  mute?: boolean;
}

const tables = [
  'node',
  'user',
  'online_log',
  'tcp_probe',
  'tcp_probe_target',
  'tcp_probe_round',
  'health_watcher',
  'health_result',
  'health_fault_node',
  'health_fault',
  'health_message',
  'health_mute',
  'health_round',
  'health_sender',
] as const;

const good: Path = () => 'page';
const key = (...parts: readonly (string | number)[]): string => parts.join('|');

/**
 * Nodes, watchers and time, as the worker finds them: every node checks in once a minute, every watcher tests every node
 * through every entry once a minute and tries again after 5 and after 15 seconds, and the worker does a round every 15
 * seconds. Everything goes through the database, as it will when the watchers are there.
 */
export class World {
  readonly clock: FixedClock;
  readonly telegram: TelegramStandIn;
  readonly database: Database;
  nodes: NodeOf[] = [];
  watchers: WatcherOf[] = [];
  path: Path = good;
  /** Whether each of the two pages comes, where a connection gets so far. At least one of them has to. */
  pages: readonly [boolean, boolean] = [true, true];
  /** The panel is not there for nodes and watchers: nothing that they say is heard. */
  isPanelAway = false;
  /** Usually one. */
  workers: Worker[] = [];
  logged = '';
  /** When an attempt failed for the first time since they were last forgotten. */
  firstFailure: number | undefined;
  forgetFailures(): void {
    this.firstFailure = undefined;
  }
  readonly #results = new Map<string, Counted>();
  #retries: { at: number; watcher: number; node: number; entry: string }[] = [];
  #heard = new Map<number, number>();
  #checkIns = new Map<number, number>();
  #waiting = new Map<string, { watcher: number; node: number; entry: string; counted: Counted }>();

  private constructor(database: Database, clock: FixedClock, telegram: TelegramStandIn) {
    this.database = database;
    this.clock = clock;
    this.telegram = telegram;
  }

  /** A fresh world in an emptied database. It begins with a minute of the panel. */
  static async begin(
    database: Database,
    {
      start = '2026-03-01T01:30:00Z',
      settings = { telegram_token: token, telegram_operator_chat: chat },
    }: { readonly start?: string; readonly settings?: Readonly<Record<string, string>> } = {},
  ): Promise<World> {
    const clock = fixedClock(new Date(start));
    const telegram = new TelegramStandIn(() => clock.now().getTime() / 1000);
    await telegram.listen();
    const world = new World(database, clock, telegram);
    for (const table of tables) await world.db.deleteFrom(table).execute();
    await world.configure(settings);
    world.addWorker();
    return world;
  }

  get db(): Unit {
    return this.database.unit({ newest: true });
  }
  get now(): number {
    return Math.floor(this.clock.now().getTime() / 1000);
  }

  async end(): Promise<void> {
    await this.telegram.close();
  }

  /** Who is told. A setting that is not given has no row. */
  async configure(settings: Readonly<Record<string, string>>): Promise<void> {
    const names = ['telegram_token', 'telegram_operator_chat', 'telegram_chatid'];
    await this.db.deleteFrom('config').where('item', 'in', names).execute();
    for (const [item, value] of Object.entries(settings)) {
      await this.db.insertInto('config').values({ item, value, class: 'im', type: 'string' }).execute();
    }
  }

  /** One more worker, as when somebody starts a second one, or the first one anew. */
  addWorker(database: Database = this.database): Worker {
    const worker = createWorker({
      database,
      clock: this.clock,
      log: createLog(this.clock, 'trace', { write: (line) => void (this.logged += line) }),
      zone: 'Asia/Shanghai',
      telegramUrl: this.telegram.url,
      telegramLimitMs: 400,
    });
    this.workers.push(worker);
    return worker;
  }

  async addNodes(...nodes: readonly NodeOf[]): Promise<void> {
    for (const node of nodes) {
      await this.db
        .insertInto('node')
        .values({ id: BigInt(node.id), name: node.name, password: `p${node.id}`, node_heartbeat: this.now - 30 })
        .execute();
      this.nodes.push({ ...node });
    }
  }

  async addWatchers(...watchers: readonly WatcherOf[]): Promise<void> {
    for (const watcher of watchers) {
      await this.db
        .insertInto('health_watcher')
        .values({
          id: watcher.id,
          name: watcher.name,
          in_china: watcher.inChina ? 1 : 0,
          key_hash: String(watcher.id).padStart(64, '0'),
          heard_at: this.now,
        })
        .execute();
      this.watchers.push({ ...watcher });
    }
  }

  node(id: number): NodeOf {
    const found = this.nodes.find((one) => one.id === id);
    if (!found) throw new Error(`there is no node ${id}`);
    return found;
  }
  watcher(id: number): WatcherOf {
    const found = this.watchers.find((one) => one.id === id);
    if (!found) throw new Error(`there is no watcher ${id}`);
    return found;
  }

  async hide(id: number): Promise<void> {
    this.node(id).hidden = true;
    await this.db.updateTable('node').set({ type: 0 }).where('id', '=', String(id)).execute();
  }
  async delete(id: number): Promise<void> {
    this.nodes = this.nodes.filter((node) => node.id !== id);
    await this.db.deleteFrom('node').where('id', '=', String(id)).execute();
  }
  async mute(subject: string, seconds: number): Promise<void> {
    await this.db
      .insertInto('health_mute')
      .values({ subject, begins_at: this.now, ends_at: this.now + seconds })
      .execute();
  }

  #test(watcher: number, node: number, entry: string): void {
    const at = this.now;
    const name = key(watcher, node, entry);
    const reached = this.path({ watcher, node, entry });
    const counted = countAttempt(this.#results.get(name), { round: at - (at % 60), at, reached });
    if (reached !== 'page') this.firstFailure ??= at;
    // what fails is tried again after 5 and after 15 seconds, until it is certain
    if (counted.failures === 1) this.#retries.push({ at: at + 5, watcher, node, entry });
    if (counted.failures === 2) this.#retries.push({ at: at + 15, watcher, node, entry });
    if (this.isPanelAway) return;
    this.#results.set(name, counted);
    this.#waiting.set(name, { watcher, node, entry, counted });
    this.#heard.set(watcher, at);
  }

  /** What happens in this second, apart from the worker. */
  #second(): void {
    const at = this.now;
    for (const node of this.nodes) {
      if (node.hidden === true || node.mute === true || this.isPanelAway) continue;
      if ((at + node.id * 7) % 60 === 0) this.#checkIns.set(node.id, at);
    }
    const due = this.#retries.filter((one) => one.at <= at);
    this.#retries = this.#retries.filter((one) => one.at > at);
    for (const { watcher, node, entry } of due) this.#test(watcher, node, entry);
    this.watchers.forEach((watcher, place) => {
      if (watcher.silent === true) return;
      this.nodes.forEach((node, index) => {
        // each watcher is through with everything in less than half a minute, and they are not in step
        if (node.hidden === true || at % 60 !== (index + place * 3) % 25) return;
        for (const entry of node.entries) this.#test(watcher.id, node.id, entry);
      });
    });
  }

  /** Writes what was said since the last round of the worker. */
  async write(): Promise<void> {
    const { db } = this;
    for (const [id, at] of this.#checkIns) {
      await db.updateTable('node').set({ node_heartbeat: at }).where('id', '=', String(id)).execute();
    }
    for (const [id, at] of this.#heard) {
      await db.updateTable('health_watcher').set({ heard_at: at }).where('id', '=', id).execute();
    }
    const rows = [...this.#waiting.values()].map(({ watcher, node, entry, counted }) => ({
      watcher_id: watcher,
      node_id: BigInt(node),
      entry,
      round: counted.round,
      tested_at: counted.at,
      reached: counted.reached,
      page_1: counted.reached === 'page' ? Number(this.pages[0]) : null,
      page_2: counted.reached === 'page' ? Number(this.pages[1]) : null,
      took_ms: counted.reached === 'page' ? 250 : null,
      failures: counted.failures,
      since: counted.since,
    }));
    if (rows.length > 0) await db.replaceInto('health_result').values(rows).execute();
    for (const said of [this.#checkIns, this.#heard, this.#waiting]) said.clear();
  }

  /** Lets time pass, second by second. The worker does its rounds 8, 23, 38 and 53 seconds into each minute. */
  async pass(seconds: number, { works = true }: { readonly works?: boolean } = {}): Promise<void> {
    for (let second = 0; second < seconds; second++) {
      this.clock.advance(1000);
      this.#second();
      if (this.now % 15 !== 8) continue;
      await this.write();
      if (works) await this.work();
    }
    await this.write();
  }

  /** One round of every worker. */
  async work(): Promise<void> {
    await Promise.all(
      this.workers.map(async (worker) => {
        await worker.round();
        await worker.send();
      }),
    );
  }

  #read = 0;
  /** The first lines of what has reached the operator since the last look. */
  heard(): string[] {
    const news = this.telegram.arrived.slice(this.#read);
    this.#read = this.telegram.arrived.length;
    return news.map(({ text }) => text.split('\n')[0] ?? '');
  }

  faults = () =>
    this.db
      .selectFrom('health_fault')
      .select(['id', 'place', 'subject', 'unstable', 'began_at', 'ended_at', 'end_reason', 'message_id', 'end_told'])
      .orderBy('id')
      .execute();
  /** The names of the faults that are open. */
  async open(): Promise<string[]> {
    const rows = await this.db.selectFrom('health_fault').select('open_name').where('ended_at', 'is', null).execute();
    return rows.map(({ open_name }) => open_name ?? '').sort();
  }
  async affected(subject: string): Promise<number[]> {
    const rows = await this.db
      .selectFrom('health_fault_node')
      .innerJoin('health_fault', 'health_fault.id', 'health_fault_node.fault_id')
      .select('node_id')
      .where('subject', '=', subject)
      .where('ended_at', 'is', null)
      .orderBy('node_id')
      .execute();
    return rows.map(({ node_id }) => Number(node_id));
  }
}

/** Another program's connections to the same database, which can be taken away from it. */
export const through = (options: DatabaseOptions, address: { readonly host: string; readonly port: number }) =>
  openDatabase({ ...options, server: address, connectTimeoutMs: 300, readTimeoutMs: 2000 });
