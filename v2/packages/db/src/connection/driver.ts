import {
  CompiledQuery,
  MysqlAdapter,
  MysqlIntrospector,
  MysqlQueryCompiler,
  SelectQueryNode,
  type DatabaseConnection,
  type Dialect,
  type Driver,
  type QueryResult,
  type TransactionSettings,
} from 'kysely';
import { DatabaseError } from './errors.ts';
import type { Link } from './link.ts';
import type { Pools } from './pools.ts';

/** A SELECT made with the query builder that takes no locks. Raw SQL can be anything, so it counts as a write. */
const onlyReads = ({ query }: CompiledQuery): boolean =>
  SelectQueryNode.is(query) && (query.endModifiers ?? []).length === 0;

const count = (report: object, key: string): bigint | undefined => {
  const value: unknown = Reflect.get(report, key);
  return typeof value === 'number' || typeof value === 'string' ? BigInt(value) : undefined;
};

/** What a row looks like is what the query builder worked out from the table types. */
const isRows = <R>(answer: unknown): answer is R[] => Array.isArray(answer);

function toResult<R>(answer: unknown): QueryResult<R> {
  if (isRows<R>(answer)) return { rows: answer };
  if (typeof answer !== 'object' || answer === null) return { rows: [] };
  const [insertId, affected, changed] = ['insertId', 'affectedRows', 'changedRows'].map((key) => count(answer, key));
  return {
    rows: [],
    ...(insertId !== undefined && insertId !== 0n && { insertId }),
    ...(affected !== undefined && { numAffectedRows: affected }),
    ...(changed !== undefined && { numChangedRows: changed }),
  };
}

/** What one unit of work remembers: whether it has written, and which server for reading it uses. */
class Unit {
  readonly pools: Pools;
  /** From the first write on, everything goes to the server that was written to: the others may be behind. */
  wrote: boolean;
  turn: number;

  constructor(pools: Pools, newest: boolean) {
    this.pools = pools;
    this.wrote = newest || !pools.separate;
    this.turn = pools.nextTurn();
  }
}

/** What the query builder takes for one connection. The real one is chosen when the statement is known. */
class UnitConnection implements DatabaseConnection {
  readonly #unit: Unit;
  #writer: Link | undefined;
  #reader: Link | undefined;
  #lost: DatabaseError | undefined;

  constructor(unit: Unit) {
    this.#unit = unit;
  }

  async executeQuery<R>(compiled: CompiledQuery): Promise<QueryResult<R>> {
    const link = await this.#choose(compiled);
    try {
      return toResult<R>(await link.ask(compiled.sql, compiled.parameters));
    } catch (error) {
      // a deadlock has ended the whole transaction, and so has the end of its connection; the statements after a
      // deadlock would each take effect at once
      if (error instanceof DatabaseError && (error.code === 'ER_LOCK_DEADLOCK' || !link.isOpen)) this.#lost = error;
      throw error;
    }
  }

  async *streamQuery<R>(compiled: CompiledQuery): AsyncIterableIterator<QueryResult<R>> {
    const link = await this.#choose(compiled);
    for await (const row of link.stream(compiled.sql, compiled.parameters)) yield toResult<R>([row]);
  }

  async rollback(): Promise<void> {
    this.#lost = undefined;
    try {
      await this.executeQuery(CompiledQuery.raw('rollback'));
    } catch (error) {
      // without its connection a transaction is over too, and whoever began it should hear why it failed, not this
      if (this.#writer?.isOpen !== false) throw error;
    }
  }

  release(): void {
    this.#writer?.release();
    this.#reader?.release();
    this.#writer = this.#reader = undefined;
  }

  async #choose(compiled: CompiledQuery): Promise<Link> {
    if (this.#lost) throw this.#lost;
    const unit = this.#unit;
    if (!unit.wrote && onlyReads(compiled)) {
      if (!this.#reader) {
        const { link, turn } = await unit.pools.reader(unit.turn);
        this.#reader = link;
        unit.turn = turn;
      }
      return this.#reader;
    }
    unit.wrote = true;
    this.#writer ??= await unit.pools.writer();
    return this.#writer;
  }
}

class UnitDriver implements Driver {
  readonly #unit: Unit;

  constructor(pools: Pools, newest: boolean) {
    this.#unit = new Unit(pools, newest);
  }

  init(): Promise<void> {
    return Promise.resolve();
  }

  acquireConnection(): Promise<UnitConnection> {
    return Promise.resolve(new UnitConnection(this.#unit));
  }

  async beginTransaction(
    connection: UnitConnection,
    { isolationLevel, accessMode }: TransactionSettings,
  ): Promise<void> {
    const settings = [isolationLevel && `isolation level ${isolationLevel}`, accessMode].filter(Boolean);
    if (settings.length > 0) await connection.executeQuery(CompiledQuery.raw(`set transaction ${settings.join(', ')}`));
    await connection.executeQuery(CompiledQuery.raw('begin'));
  }

  async commitTransaction(connection: UnitConnection): Promise<void> {
    await connection.executeQuery(CompiledQuery.raw('commit'));
  }

  async rollbackTransaction(connection: UnitConnection): Promise<void> {
    await connection.rollback();
  }

  releaseConnection(connection: UnitConnection): Promise<void> {
    connection.release();
    return Promise.resolve();
  }

  /** The connections belong to the whole program, and `Database.close` closes them. */
  destroy(): Promise<void> {
    return Promise.resolve();
  }
}

/** Lets the query builder speak to our connections, as one unit of work. `newest`: as if it had written already. */
export const unitDialect = (pools: Pools, newest: boolean): Dialect => ({
  createDriver: () => new UnitDriver(pools, newest),
  createQueryCompiler: () => new MysqlQueryCompiler(),
  createAdapter: () => new MysqlAdapter(),
  createIntrospector: (db) => new MysqlIntrospector(db),
});
