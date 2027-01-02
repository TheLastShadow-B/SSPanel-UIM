import type { Clock } from '@panel/core';
import { DatabaseError, type Database } from '@panel/db';
import { describeFailure, type Log } from '@panel/program';
import { doRound } from './health/round.ts';
import { tidy } from './health/tidy.ts';
import { Sender } from './telegram/sender.ts';
import { readRecipient } from './telegram/settings.ts';

/** The work that is done again and again. None of it throws: what goes wrong is a line in the log, and is tried again. */
export interface Worker {
  /** Looks at everything once: faults begin and end, and what is to be told is stored. */
  round(): Promise<void>;
  /** Sends what is stored. */
  send(): Promise<void>;
  /** Nothing new is begun any more. */
  stop(): void;
}

const hour = 3600;

export function createWorker({
  database,
  clock,
  log,
  zone,
  telegramUrl,
  telegramLimitMs,
  secrets = [],
}: {
  readonly database: Database;
  readonly clock: Clock;
  readonly log: Log;
  /** The time zone of the panel, in which the operator reads times. */
  readonly zone: string;
  readonly telegramUrl: string;
  /** For one request, from the connection to the whole answer. */
  readonly telegramLimitMs: number;
  /** What must never stand in the log. */
  readonly secrets?: readonly string[];
}): Worker {
  const now = (): number => Math.floor(clock.now().getTime() / 1000);
  const sender = new Sender({ database, now, log, url: telegramUrl, limitMs: telegramLimitMs });
  let isAway = false;
  let reasonTold: string | undefined;
  let tidiedAt: number | undefined;
  let token: string | undefined;

  /** Does a piece of work. Says once that the database went away, and once that it came back. */
  const attempt = async (what: string, work: () => Promise<void>): Promise<void> => {
    try {
      await work();
      if (isAway) log.info('the database is back');
      isAway = false;
    } catch (error) {
      if (!(error instanceof DatabaseError && error.isAway)) {
        const hidden = token === undefined ? secrets : [...secrets, token];
        log.error({ error: describeFailure(error, hidden) }, `${what} failed, and is tried again`);
      } else if (!isAway) {
        isAway = true;
        log.warn({ code: error.code }, 'the database is away: nobody looks at nodes until it is back');
      }
    }
  };

  const findRecipient = async (): Promise<boolean> => {
    const found = await readRecipient(database.unit({ newest: true }));
    if (found.recipient) {
      token = found.recipient.token;
      reasonTold = undefined;
      return true;
    }
    if (found.reason !== reasonTold) log.warn({ reason: found.reason }, 'nobody is told of faults, they are only kept');
    reasonTold = found.reason;
    return false;
  };

  return {
    round: () =>
      attempt('the round', async () => {
        const isTold = await findRecipient();
        await doRound(database.unit({ newest: true }), { now, log, zone, isTold });
        const at = now();
        if (tidiedAt !== undefined && tidiedAt <= at && at - tidiedAt < hour) return;
        await tidy(database.unit({ newest: true }), at);
        tidiedAt = at;
      }),
    send: () => attempt('sending', () => sender.send()),
    stop: () => {
      sender.stop();
    },
  };
}
