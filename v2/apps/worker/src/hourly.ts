/** For what lasts and has to be said loudly: at once, and again every hour while it does. */
export class Hourly {
  #saidAt: number | undefined;

  /** Whether it is to be said now. Then it counts as said. */
  isDue(now: number): boolean {
    // a time that lies ahead is from before the clock was set back
    if (this.#saidAt !== undefined && this.#saidAt <= now && now - this.#saidAt < 3600) return false;
    this.#saidAt = now;
    return true;
  }

  /** It is over. The next time is said at once. */
  reset(): void {
    this.#saidAt = undefined;
  }
}
