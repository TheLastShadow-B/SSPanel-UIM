import { isDeaf, type Clock } from '@panel/core';
import { DatabaseError, type Database } from '@panel/db';
import { describeFailure, readRecipient, type Log } from '@panel/program';
import { doRound, type Looked } from './health/round.ts';
import { tidy } from './health/tidy.ts';
import { Hourly } from './hourly.ts';
import { Sender } from './telegram/sender.ts';
import { Unheard } from './unheard.ts';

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
/** The API stamps the check-ins. One that lies so many seconds ahead comes from a clock that is not the one here. */
const mostAhead = 15;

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
  const unheard = new Unheard(log);
  const sender = new Sender({ database, now, log, unheard, url: telegramUrl, limitMs: telegramLimitMs });
  let isAway = false;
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

  const deaf = new Hourly();
  /** When nobody could have been heard for a while, no silence is found, and that looks as if all were well. */
  const warnOfDeafness = (at: number, { deafSince }: Looked['listening']): void => {
    if (!isDeaf({ deafSince }, at)) deaf.reset();
    else if (deaf.isDue(at)) {
      const minutes = Math.floor((at - deafSince) / 60);
      log.error({ minutes }, 'nobody who falls silent would be noticed: the rounds of the worker are too far apart');
    }
  };

  const otherClock = new Hourly();
  /** Everything is compared by time. With clocks that differ, everybody is silent, or nobody, and both are wrong. */
  const warnOfClocks = ({ now: at, newestCheckIn }: Looked): void => {
    const seconds = newestCheckIn - at;
    if (seconds <= mostAhead || !otherClock.isDue(at)) return;
    log.error({ seconds }, 'a check-in lies ahead: the clocks of the API and the worker differ, and must not');
  };

  return {
    round: () =>
      attempt('the round', async () => {
        const { recipient, reason } = await readRecipient(database.unit({ newest: true }));
        if (recipient) {
          token = recipient.token;
          unheard.somebody();
        } else {
          unheard.nobody(reason);
        }
        const looked = await doRound(database.unit({ newest: true }), {
          now,
          log,
          zone,
          isTold: recipient !== undefined,
        });
        if (!recipient) unheard.missed(reason, looked.missed, looked.now);
        warnOfDeafness(looked.now, looked.listening);
        warnOfClocks(looked);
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
