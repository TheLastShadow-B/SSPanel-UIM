import type { nodeRow, nodeStatus } from '@panel/contract';
import type { Unit } from '@panel/db';
import { linesOfNodes } from '@panel/program';
import type { z } from 'zod';
import { shared } from '../../load/shared.ts';
import type { Log } from '../../log/log.ts';
import type { Services } from '../../services.ts';
import { usersOnline } from './online.ts';
import { describeRow, describeStatus, listedRow, statusRow, type Around } from './row.ts';

/**
 * What the other tables say about every node, or about one. The same few questions, however many nodes there are. They
 * go out together: one after the other, they would take four times as long on a slow database, while many wait.
 */
export async function around({ clock, config }: Services, db: Unit, log: Log, node?: number): Promise<Around> {
  const now = clock.now();
  const seconds = Math.floor(now.getTime() / 1000);
  const [online, lines] = await Promise.all([
    usersOnline(db, seconds, node),
    linesOfNodes(db, { now: seconds, log, ...(node !== undefined && { node }) }),
  ]);
  return { now, zone: config.timeZone, online, lines };
}

/** All nodes as the database had them at one moment, for everybody who asked just before. */
export class NodesReading {
  readonly #rows: readonly unknown[];
  readonly #around: Around;
  #listed: readonly z.input<typeof nodeRow>[] | undefined;
  #statuses: readonly z.input<typeof nodeStatus>[] | undefined;

  private constructor(rows: readonly unknown[], others: Around) {
    this.#rows = rows;
    this.#around = others;
  }

  static async read(services: Services): Promise<NodesReading> {
    // it belongs to no single request
    const db = services.database.unit();
    const [rows, others] = await Promise.all([
      db.selectFrom('node').select(listedRow.keyof().options).orderBy('id').execute(),
      around(services, db, services.log),
    ]);
    return new NodesReading(rows, others);
  }

  get listed(): readonly z.input<typeof nodeRow>[] {
    this.#listed ??= this.#rows.map((row) => describeRow(listedRow.parse(row), this.#around));
    return this.#listed;
  }

  get statuses(): readonly z.input<typeof nodeStatus>[] {
    this.#statuses ??= this.#rows.map((row) => describeStatus(statusRow.parse(row), this.#around));
    return this.#statuses;
  }
}

const readings = new WeakMap<Services, () => Promise<NodesReading>>();

/**
 * All nodes, read after this was called, together with everybody else who waits for them. A page asks every few seconds,
 * and many can be open. Whoever calls it has been let in already.
 */
export function readNodes(services: Services): Promise<NodesReading> {
  const read = readings.get(services) ?? shared(() => NodesReading.read(services));
  readings.set(services, read);
  return read();
}
