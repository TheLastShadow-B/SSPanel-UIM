import { DatabaseError, transaction, type Database, type Unit } from '@panel/db';
import { readRecipient, type Log, type Recipient } from '@panel/program';
import { z } from 'zod';
import type { Unheard } from '../unheard.ts';
import { firstOf, hurry, isDue, nextOf, waitingRow, waitOfMessage, type Waiting } from './line.ts';
import { askWhoItIs, sendMessage, type Failed, type Outcome } from './telegram.ts';

const way = 'telegram';
const columns = [
  ...(['id', 'kind', 'reply_to', 'created_at'] as const),
  ...(['failures', 'tried_at', 'wait_s', 'doubt_since', 'hurried_at'] as const),
];

/** Telegram can ask for a whole day. It is asked again after this time all the same, because one try does no harm. */
const longestWait = 600;
/** How long nothing is sent after so many failures in a row. Whatever waits is out two minutes after Telegram is back. */
const waitOfWay = (failures: number): number => Math.min(15 * 2 ** (failures - 1), 75);

const senderRow = z.object({
  failures: z.int(),
  failing_since: z.int().nullable(),
  tried_at: z.int().nullable(),
  wait_s: z.int(),
});
type SenderState = z.output<typeof senderRow>;
const messageRow = z.object({
  body: z.string(),
  reply_to_telegram: z.string().transform(Number).pipe(z.int()).nullable(),
});

interface Sent {
  readonly message: string;
  /** The first message about what it tells the end of. */
  readonly ends: string | undefined;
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
  readonly #unheard: Unheard;
  readonly #url: string;
  readonly #limitMs: number;
  /** What went out while the database could not note it. */
  #unnoted: readonly Sent[] = [];
  /** What was tried since `send` began. None is tried twice at a time. */
  readonly #tried = new Set<string>();
  /** Why the last message did not go out. */
  #reason = 'it took none before this worker began';
  #isStopped = false;

  constructor(options: {
    readonly database: Database;
    readonly now: () => number;
    readonly log: Log;
    /** Hears of it when a message cannot go out. */
    readonly unheard: Unheard;
    readonly url: string;
    readonly limitMs: number;
  }) {
    this.#database = options.database;
    this.#now = options.now;
    this.#log = options.log;
    this.#unheard = options.unheard;
    this.#url = options.url;
    this.#limitMs = options.limitMs;
  }

  /** Sends everything that is due, until something fails. */
  async send(): Promise<void> {
    this.#tried.clear();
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
      for (const sent of this.#unnoted) await this.#note(trx, sent);
      return (await this.#sendOldest(trx, sender)) ? 'more' : 'nothing';
    });
    // only now is it certain that the database has it
    if (next !== 'busy') this.#unnoted = [];
    return next === 'more';
  }

  /** Sends the oldest message that is due. Returns whether another one may follow it. */
  async #sendOldest(trx: Unit, sender: SenderState): Promise<boolean> {
    const now = this.#now();
    const waiting = await trx
      .selectFrom('health_message')
      .select(columns)
      .where('sent_at', 'is', null)
      .orderBy('id')
      .execute();
    const messages = waiting.map((row) => waitingRow.parse(row));
    if (messages.length > 0) {
      const { recipient, reason: nobody } = await readRecipient(trx);
      if (!recipient) {
        this.#unheard.missed(nobody, { messages: messages.map(({ id }) => id) }, now);
        return false;
      }
      if (isDue(sender.tried_at, sender.wait_s, now)) {
        const next = nextOf(messages, { stillOpen: await this.#stillOpen(trx, messages), tried: this.#tried, now });
        if (next) return this.#try(trx, { sender, messages, next, recipient });
        const isInDoubt = messages.some(({ doubt_since }) => doubt_since !== null);
        if (sender.failures > 0 && isInDoubt) return this.#askWhetherItIsThere(trx, { sender, messages, recipient });
      }
    }
    this.#sayWhetherHeard(sender, messages, now);
    return false;
  }

  /** The first messages of those faults that are not over yet. */
  async #stillOpen(trx: Unit, messages: readonly Waiting[]): Promise<ReadonlySet<string>> {
    const ending = messages.filter(({ kind }) => kind === 'end').map(firstOf);
    if (ending.length === 0) return new Set();
    const rows = await trx
      .selectFrom('health_fault')
      .select('message_id')
      .where('message_id', 'in', ending)
      .where('open_name', 'is not', null)
      .execute();
    return new Set(rows.flatMap(({ message_id }) => message_id ?? []));
  }

  /** Sends this message and notes what came of it. Returns whether another one may follow it. */
  async #try(
    trx: Unit,
    {
      sender,
      messages,
      next,
      recipient,
    }: {
      readonly sender: SenderState;
      readonly messages: readonly Waiting[];
      readonly next: Waiting;
      readonly recipient: Recipient;
    },
  ): Promise<boolean> {
    this.#tried.add(next.id);
    const outcome = await this.#deliver(trx, next.id, recipient);
    if (outcome.result === 'sent') {
      const sent: Sent = {
        message: next.id,
        ends: next.kind === 'end' ? firstOf(next) : undefined,
        telegramId: outcome.telegramId,
        at: this.#now(),
      };
      this.#unnoted = [...this.#unnoted, sent];
      await this.#note(trx, sent);
      await this.#isBack(trx, sender);
      return true;
    }
    if (outcome.result === 'failed') {
      await this.#rest(trx, { sender, messages, message: next.id }, outcome);
      return false;
    }
    // it concerns this message alone, and when Telegram has taken it, every further try makes one more of it
    const { result, reason } = outcome;
    this.#reason = reason;
    const at = this.#now();
    const failures = next.failures + 1;
    const isInDoubt = result === 'unknown';
    const since = isInDoubt ? Math.min(next.doubt_since ?? at, at) : null;
    const wait = waitOfMessage(failures, since === null ? undefined : at - since);
    this.#log.warn(
      { message: next.id, reason, failures, seconds: wait },
      isInDoubt ? 'nobody knows whether Telegram took a message' : 'Telegram did not take a message',
    );
    await trx
      .updateTable('health_message')
      .set({ failures, tried_at: at, wait_s: wait, doubt_since: since })
      .where('id', '=', next.id)
      .execute();
    return isInDoubt ? this.#askWhetherItIsThere(trx, { sender, messages, recipient }) : true;
  }

  /**
   * An answer was lost. Whether that was for the message or for Telegram itself is told by a question that changes
   * nothing. While that one is not answered either, nothing is sent, and it is asked again. As soon as it is, whatever
   * waits for its answer hurries. Returns whether a message may follow.
   */
  async #askWhetherItIsThere(
    trx: Unit,
    {
      sender,
      messages,
      recipient,
    }: { readonly sender: SenderState; readonly messages: readonly Waiting[]; readonly recipient: Recipient },
  ): Promise<boolean> {
    const outcome = await askWhoItIs({ url: this.#url, limitMs: this.#limitMs, recipient });
    if (outcome.result === 'failed') {
      await this.#rest(trx, { sender, messages }, outcome);
      return false;
    }
    if (sender.failures > 0) {
      await this.#isBack(trx, sender);
      await this.#hurry(trx);
    }
    return true;
  }

  /** Telegram answers again, so what waits for an answer that was lost is tried again soon, but for these. */
  async #hurry(trx: Unit, except: ReadonlySet<string> = new Set()): Promise<void> {
    const now = this.#now();
    const rows = await trx
      .selectFrom('health_message')
      .select(columns)
      .where('sent_at', 'is', null)
      .where('doubt_since', 'is not', null)
      .execute();
    for (const message of rows.map((row) => waitingRow.parse(row))) {
      const sooner = except.has(message.id) ? undefined : hurry(message, now);
      if (!sooner) continue;
      await trx
        .updateTable('health_message')
        .set({ wait_s: sooner.wait_s, hurried_at: sooner.hurried_at.join(',') })
        .where('id', '=', message.id)
        .execute();
    }
  }

  /** Nothing is sent for a while. */
  async #rest(
    trx: Unit,
    {
      sender,
      messages,
      message,
    }: { readonly sender: SenderState; readonly messages: readonly Waiting[]; readonly message?: string },
    { reason, waitSeconds }: Failed,
  ): Promise<void> {
    const at = this.#now();
    this.#reason = reason;
    const failures = sender.failures + 1;
    const wait = Math.min(waitSeconds ?? waitOfWay(failures), longestWait);
    const what = message === undefined ? 'Telegram does not answer' : 'Telegram did not take a message';
    this.#log.warn({ message, reason, failures, seconds: wait }, what);
    const since = sender.failing_since !== null && sender.failing_since <= at ? sender.failing_since : at;
    const state: SenderState = { failures, failing_since: since, tried_at: at, wait_s: wait };
    await this.#keep(trx, state);
    this.#sayWhetherHeard(state, messages, at);
  }

  async #isBack(trx: Unit, sender: SenderState): Promise<void> {
    if (sender.failures > 0) this.#log.info('Telegram takes messages again');
    await this.#keep(trx, { failures: 0, failing_since: null, tried_at: null, wait_s: 0 });
  }

  /**
   * Says it loudly when the operator has heard nothing for too long. Every round of sending ends with this, whether or
   * not it tried anything: a wait can be long, and nobody would know meanwhile.
   */
  #sayWhetherHeard(sender: SenderState, messages: readonly Waiting[], now: number): void {
    const failed = messages.flatMap(({ failures, created_at }) => (failures > 0 ? [created_at] : []));
    const since = [...(sender.failing_since === null ? [] : [sender.failing_since]), ...failed];
    if (messages.length === 0 || since.length === 0) this.#unheard.heard();
    else this.#unheard.away(this.#reason, { since: Math.min(...since), now });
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

  async #note(trx: Unit, { message, ends, telegramId, at }: Sent): Promise<void> {
    await trx
      .updateTable('health_message')
      .set({ sent_at: at, telegram_id: BigInt(telegramId) })
      .where('id', '=', message)
      .execute();
    await this.#hurry(trx, this.#tried);
    if (ends === undefined) return;
    // what the end has overtaken does not wait any more, and has no number that anything could answer
    await trx
      .updateTable('health_message')
      .set({ sent_at: at })
      .where('sent_at', 'is', null)
      .where('id', '<', message)
      .where((row) =>
        row.or([row('id', '=', ends), row.and([row('kind', '=', 'reminder'), row('reply_to', '=', ends)])]),
      )
      .execute();
  }

  async #keep(trx: Unit, state: SenderState): Promise<void> {
    await trx.updateTable('health_sender').set(state).where('way', '=', way).execute();
  }
}
