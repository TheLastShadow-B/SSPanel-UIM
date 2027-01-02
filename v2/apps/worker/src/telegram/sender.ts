import { DatabaseError, transaction, type Database, type Unit } from '@panel/db';
import type { Log } from '@panel/program';
import { z } from 'zod';
import { readRecipient, type Recipient } from './settings.ts';
import { sendMessage, type Outcome } from './telegram.ts';

const way = 'telegram';
/** Telegram may be away for a moment. After so long the operator hears nothing of faults, and the log has to say so. */
const loudAfter = 300;
const loudAgainAfter = 3600;

/** How long nothing is sent after so many failures in a row. */
const waitOfWay = (failures: number): number => Math.min(15 * 2 ** (failures - 1), 120);
/** How long a message waits that Telegram refused so many times, while others go out. */
const waitOfMessage = (failures: number): number => Math.min(60 * 2 ** (failures - 1), 3600);

const id = z.string().regex(/^[0-9]+$/);
const senderRow = z.object({
  failures: z.int(),
  failing_since: z.int().nullable(),
  tried_at: z.int().nullable(),
  wait_s: z.int(),
});
type SenderState = z.output<typeof senderRow>;
const waitingRow = z.object({ id, failures: z.int(), tried_at: z.int().nullable(), created_at: z.int() });
const messageRow = z.object({
  body: z.string(),
  reply_to_telegram: z.string().transform(Number).pipe(z.int()).nullable(),
});

/** Whether it is time again. A try that lies ahead is from before the clock was set back, and holds up nothing. */
const isDue = (triedAt: number | null, wait: number, now: number): boolean =>
  triedAt === null || triedAt > now || now - triedAt >= wait;

interface Sent {
  readonly message: string;
  readonly telegramId: number;
  readonly at: number;
}

/**
 * Sends what is stored, the oldest first. Whoever sends holds the row of this way until the result is noted, so no
 * other worker sends at that time. That a message went out and nobody could note it happens only when the worker is
 * killed, or the database goes away, in that moment.
 */
export class Sender {
  readonly #database: Database;
  readonly #now: () => number;
  readonly #log: Log;
  readonly #url: string;
  readonly #limitMs: number;
  /** What went out while the database could not note it. */
  #unnoted: Sent | undefined;
  #loudAt: number | undefined;
  #isStopped = false;

  constructor(options: {
    readonly database: Database;
    readonly now: () => number;
    readonly log: Log;
    readonly url: string;
    readonly limitMs: number;
  }) {
    this.#database = options.database;
    this.#now = options.now;
    this.#log = options.log;
    this.#url = options.url;
    this.#limitMs = options.limitMs;
  }

  /** Sends everything that is due, until something fails. */
  async send(): Promise<void> {
    while (!this.#isStopped && (await this.#sendNext())) {
      // one after the other
    }
  }

  /** The message that is on its way is the last one. */
  stop(): void {
    this.#isStopped = true;
  }

  /** Sends one message. Returns whether there may be another one to send now. */
  async #sendNext(): Promise<boolean> {
    const db = this.#database.unit({ newest: true });
    const next = await transaction(db, async (trx) => {
      const sender = await this.#lock(trx);
      if (!sender) return 'busy';
      if (this.#unnoted) await this.#note(trx, this.#unnoted);
      return (await this.#sendOldest(trx, sender)) ? 'more' : 'nothing';
    });
    // only now is it certain that the database has it
    if (next !== 'busy') this.#unnoted = undefined;
    return next === 'more';
  }

  /** Sends the oldest message that is due. Returns whether another one may follow it. */
  async #sendOldest(trx: Unit, sender: SenderState): Promise<boolean> {
    const now = this.#now();
    if (!isDue(sender.tried_at, sender.wait_s, now)) return false;
    const waiting = await trx
      .selectFrom('health_message')
      .select(['id', 'failures', 'tried_at', 'created_at'])
      .where('sent_at', 'is', null)
      .orderBy('id')
      .execute();
    const next = waiting
      .map((row) => waitingRow.parse(row))
      .find(({ failures, tried_at }) => isDue(tried_at, failures === 0 ? 0 : waitOfMessage(failures), now));
    if (!next) return false;
    const { recipient } = await readRecipient(trx);
    if (!recipient) return false;

    const outcome = await this.#deliver(trx, next.id, recipient);
    if (outcome.result === 'sent') {
      this.#unnoted = { message: next.id, telegramId: outcome.telegramId, at: this.#now() };
      await this.#note(trx, this.#unnoted);
      if (sender.failures > 0) this.#log.info('Telegram takes messages again');
      await this.#keep(trx, { failures: 0, failing_since: null, tried_at: null, wait_s: 0 });
      return true;
    }
    const at = this.#now();
    const isRefused = outcome.result === 'refused';
    const failures = (isRefused ? next.failures : sender.failures) + 1;
    const wait = isRefused ? waitOfMessage(failures) : (outcome.waitSeconds ?? waitOfWay(failures));
    const { reason } = outcome;
    this.#log.warn({ message: next.id, reason, failures, seconds: wait }, 'Telegram did not take a message');
    if (isRefused) {
      await trx.updateTable('health_message').set({ failures, tried_at: at }).where('id', '=', next.id).execute();
      this.#sayLoudly(next.created_at, at, reason);
      return true;
    }
    const since = sender.failing_since !== null && sender.failing_since <= at ? sender.failing_since : at;
    await this.#keep(trx, { failures, failing_since: since, tried_at: at, wait_s: wait });
    this.#sayLoudly(since, at, reason);
    return false;
  }

  /** The state of this way, which nobody else has until the transaction ends. Undefined: somebody is sending just now. */
  async #lock(trx: Unit): Promise<SenderState | undefined> {
    const read = () =>
      trx
        .selectFrom('health_sender')
        .select(['failures', 'failing_since', 'tried_at', 'wait_s'])
        .where('way', '=', way)
        .forUpdate()
        .noWait()
        .executeTakeFirst();
    try {
      let row = await read();
      if (!row) {
        await trx.insertInto('health_sender').ignore().values({ way }).execute();
        row = await read();
      }
      return senderRow.parse(row);
    } catch (error) {
      if (error instanceof DatabaseError && /^ER_LOCK_(WAIT_TIMEOUT|DEADLOCK|NOWAIT)$/.test(error.code))
        return undefined;
      throw error;
    }
  }

  async #deliver(trx: Unit, message: string, recipient: Recipient): Promise<Outcome> {
    const row = await trx
      .selectFrom('health_message as message')
      .leftJoin('health_message as first', 'first.id', 'message.reply_to')
      .select(['message.body', 'first.telegram_id as reply_to_telegram'])
      .where('message.id', '=', message)
      .executeTakeFirstOrThrow();
    const { body, reply_to_telegram } = messageRow.parse(row);
    return sendMessage(
      { url: this.#url, limitMs: this.#limitMs, recipient },
      { text: body, replyTo: reply_to_telegram ?? undefined },
    );
  }

  async #note(trx: Unit, { message, telegramId, at }: Sent): Promise<void> {
    await trx
      .updateTable('health_message')
      .set({ sent_at: at, telegram_id: BigInt(telegramId) })
      .where('id', '=', message)
      .execute();
  }

  async #keep(
    trx: Unit,
    state: { failures: number; failing_since: number | null; tried_at: number | null; wait_s: number },
  ): Promise<void> {
    await trx.updateTable('health_sender').set(state).where('way', '=', way).execute();
  }

  /** `since`: from when on the operator could not hear something. */
  #sayLoudly(since: number, now: number, reason: string): void {
    if (now - since < loudAfter) return;
    if (this.#loudAt !== undefined && this.#loudAt <= now && now - this.#loudAt < loudAgainAfter) return;
    this.#loudAt = now;
    this.#log.error(
      { reason, minutes: Math.floor((now - since) / 60) },
      'nobody hears of faults: Telegram takes no message',
    );
  }
}
