import { healthTimes } from '@panel/core';
import type { Log } from '@panel/program';
import { Hourly } from './hourly.ts';

/** Telegram may be away for a moment. After so long the operator hears nothing of faults, and somebody has to say so. */
const loudAfter = 300;

/** Faults that began, that are still open and that are over, and messages that wait. */
const things = ['began', 'open', 'over', 'messages'] as const;
/** What nobody heard of, by its numbers. */
export type Missed = Readonly<Partial<Record<(typeof things)[number], readonly string[]>>>;

/**
 * Everything comes here that the operator should hear and cannot be told on Telegram. For now the log is all that is
 * left, so it says so loudly.
 *
 * **Mail goes in here.** It is to be the second way, and the panel cannot send any yet; that comes with M10. Both cases
 * in which it is needed are here already: `missed`, when nobody is set on Telegram, and `away`, when Telegram has taken
 * nothing for five minutes. The words of a mail are those of the messages that are stored and not sent. They are only
 * stored when there is somebody to hear them, so `createWorker` has to count an operator with an address as somebody.
 */
export class Unheard {
  readonly #log: Log;
  #reason: string | undefined;
  /** When each thing was said to be missed. */
  readonly #said = new Map<string, number>();
  readonly #away = new Hourly();

  constructor(log: Log) {
    this.#log = log;
  }

  /** Somebody is set who is told. */
  somebody(): void {
    this.#reason = undefined;
    this.#said.clear();
  }

  /** Nobody is set who is told. That is said once, also when nothing is broken, so that it is known before it matters. */
  nobody(reason: string): void {
    if (reason !== this.#reason) this.#log.warn({ reason }, 'nobody is told of faults, they are only kept');
    this.#reason = reason;
  }

  /** Something could not be told, because nobody is set. Each thing is said once, and again while it is so. */
  missed(reason: string, missed: Missed, now: number): void {
    for (const [thing, at] of this.#said) {
      if (at > now || now - at >= healthTimes.nextReminder) this.#said.delete(thing);
    }
    const fresh = things.flatMap((what) => {
      const left = (missed[what] ?? []).filter((id) => !this.#said.has(`${what} ${id}`));
      for (const id of left) this.#said.set(`${what} ${id}`, now);
      return left.length > 0 ? [[what, left] as const] : [];
    });
    if (fresh.length === 0) return;
    this.#log.error({ reason, ...Object.fromEntries(fresh) }, 'nobody hears of faults: nobody is set who is told');
  }

  /** Telegram takes no message. `since`: from when on the operator could not hear something. */
  away(reason: string, { since, now }: { readonly since: number; readonly now: number }): void {
    if (now - since < loudAfter || !this.#away.isDue(now)) return;
    const minutes = Math.floor((now - since) / 60);
    this.#log.error({ reason, minutes }, 'nobody hears of faults: Telegram takes no message');
  }

  /** Nothing waits that Telegram did not take. */
  heard(): void {
    this.#away.reset();
  }
}
