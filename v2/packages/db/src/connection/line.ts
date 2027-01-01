import { DatabaseError } from './errors.ts';

/** Those who wait for something, in the order in which they came. Nobody waits without end. */
export class Line<T> {
  readonly #waiting = new Set<PromiseWithResolvers<T>>();

  get isEmpty(): boolean {
    return this.#waiting.size === 0;
  }

  async wait(limitMs: number): Promise<T> {
    const turn = Promise.withResolvers<T>();
    this.#waiting.add(turn);
    const timer = setTimeout(() => {
      this.#waiting.delete(turn);
      turn.reject(new DatabaseError('ENOTFREE'));
    }, limitMs);
    try {
      return await turn.promise;
    } catch (error) {
      // made here once more, so that its stack shows who waited
      throw error instanceof DatabaseError ? new DatabaseError(error.code) : error;
    } finally {
      clearTimeout(timer);
    }
  }

  /** Ends the wait of the first, who is given this. Says whether there was one. */
  serve(what: T): boolean {
    const [first] = this.#waiting;
    if (!first) return false;
    this.#waiting.delete(first);
    first.resolve(what);
    return true;
  }

  refuseAll(error: DatabaseError): void {
    for (const one of this.#waiting) one.reject(error);
    this.#waiting.clear();
  }
}
