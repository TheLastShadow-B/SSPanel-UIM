import { createHmac, randomUUID } from 'node:crypto';
import type { Clock } from '@panel/core';
import type { Redis } from 'ioredis';
import type { Config } from '../../config/config.ts';
import { ProblemError } from '../../errors/problem.ts';
import type { Log } from '../../log/log.ts';
import { comeAgain } from '../../passwords/queue.ts';

const windowMs = 15 * 60 * 1000;
/** After this long a try that never ended, because the program did, is no longer under way. */
const underWayMs = 60 * 1000;

/** Who tries to sign in, as far as the limits are concerned. */
export type Trier =
  | {
      /** A browser that has signed in to this account before: nobody else can use up what it may do. */
      readonly kind: 'known browser';
      readonly browser: string;
      readonly email: string;
    }
  | {
      readonly kind: 'anybody';
      readonly email: string;
      readonly network: string;
      /** Many customers reach the panel through a node, and share its address. */
      readonly isNode: boolean;
    };

interface Limit {
  /** What is counted together. */
  readonly of: readonly string[];
  readonly most: number;
  readonly counts: 'failure' | 'success';
}

/** Every limit that a try has to keep to. A success forgets the failures that the first one holds. */
function limitsOf(trier: Trier): readonly Limit[] {
  // each costs a check of a password, so that somebody with an account of their own cannot do it without end
  const successes: Limit = { of: ['successes', trier.email], most: 30, counts: 'success' };
  if (trier.kind === 'known browser') {
    return [
      { of: ['browser', trier.browser, trier.email], most: 5, counts: 'failure' },
      // one account can have as many browsers as its owner likes to make up
      { of: ['known browsers', trier.email], most: 20, counts: 'failure' },
      successes,
    ];
  }
  return [
    { of: ['both', trier.email, trier.network], most: 5, counts: 'failure' },
    { of: ['account', trier.email], most: 20, counts: 'failure' },
    { of: ['network', trier.network], most: trier.isNode ? 500 : 50, counts: 'failure' },
    successes,
  ];
}

/*
 * Each limit has two sorted sets with times: what was counted, and the tries that are under way. A try goes in only
 * when there is room for both together, in one step, so requests at the same moment cannot all find room.
 *
 * KEYS: for each limit what was counted, and what is under way. ARGV: the time; the start of the window; since when a
 * try counts as under way; for how long it does; the name of this try; the limits.
 * Returns 0 when it may go on, -1 when it may not because of tries that are under way, or how many milliseconds it
 * takes until there is room again.
 */
const enter = `
local wait, busy = 0, false
for i = 1, #KEYS / 2 do
  local counted, running, most = KEYS[2 * i - 1], KEYS[2 * i], tonumber(ARGV[5 + i])
  redis.call('ZREMRANGEBYSCORE', counted, '-inf', ARGV[2])
  redis.call('ZREMRANGEBYSCORE', running, '-inf', ARGV[3])
  local count = redis.call('ZCARD', counted)
  if count >= most then
    local next = redis.call('ZRANGE', counted, count - most, count - most, 'WITHSCORES')
    wait = math.max(wait, tonumber(next[2]) - tonumber(ARGV[2]))
  elseif count + redis.call('ZCARD', running) >= most then
    busy = true
  end
end
if wait > 0 then return wait end
if busy then return -1 end
for i = 2, #KEYS, 2 do
  redis.call('ZADD', KEYS[i], ARGV[1], ARGV[5])
  redis.call('PEXPIRE', KEYS[i], ARGV[4])
end
return 0`;

/*
 * A try is over. KEYS: as above. ARGV: the time; the length of the window; the name of this try; what became of it
 * ('failure', 'success', or anything else for neither); for each limit what it counts.
 */
const finish = `
local forgotten = {}
if ARGV[4] == 'success' then forgotten = redis.call('ZRANGE', KEYS[1], 0, -1) end
for i = 1, #KEYS / 2 do
  local counted = KEYS[2 * i - 1]
  redis.call('ZREM', KEYS[2 * i], ARGV[3])
  if #forgotten > 0 and ARGV[4 + i] == 'failure' then redis.call('ZREM', counted, unpack(forgotten)) end
  if ARGV[4 + i] == ARGV[4] then
    redis.call('ZADD', counted, ARGV[1], ARGV[3])
    redis.call('PEXPIRE', counted, ARGV[2])
  end
end
return 0`;

/** How a try ended: the password was wrong, or right, or nobody found out. */
export type Outcome = 'failure' | 'success' | 'neither';

/** A try that goes on. Say how it ended, once. */
export type Finish = (outcome: Outcome) => Promise<void>;

/** Refuses a try only because of others that will be over in a moment. */
export const underWay = new ProblemError('too_many_requests', {
  headers: { 'retry-after': String(comeAgain.underWay) },
});

/**
 * Lets a try to sign in go on, or refuses it with 429. The email address is the one that was typed, so an account
 * that does not exist has the same limits as one that does. Without Redis nothing can be counted, and nobody goes on.
 */
export async function startTry(
  {
    redis,
    clock,
    log,
    config,
  }: { readonly redis: Redis; readonly clock: Clock; readonly log: Log; readonly config: Config },
  trier: Trier,
): Promise<Finish> {
  const limits = limitsOf(trier);
  // Redis learns neither the email address nor the network address
  const keys = limits.flatMap(({ of }) => {
    const name = createHmac('sha256', config.key).update(JSON.stringify(['sign-in', ...of]));
    const key = `sign-in:${name.digest('hex')}`;
    return [key, `${key}:under-way`];
  });
  const name = randomUUID();
  const now = clock.now().getTime();
  let wait: unknown;
  try {
    const times = [now, now - windowMs, now - underWayMs, underWayMs];
    wait = await redis.eval(enter, keys.length, ...keys, ...times, name, ...limits.map(({ most }) => most));
    if (typeof wait !== 'number') throw new TypeError('not the answer of the script');
  } catch (error) {
    log.error({ code: error instanceof Error ? error.name : 'unknown' }, 'sign-in: Redis does not answer');
    throw new ProblemError('unavailable', { headers: { 'retry-after': '5' } });
  }
  if (wait < 0) throw underWay;
  if (wait > 0) {
    // a clock that was set back can make it longer than the window
    const seconds = Math.ceil(Math.min(wait, windowMs) / 1000);
    throw new ProblemError('too_many_requests', { headers: { 'retry-after': String(seconds) } });
  }
  return async (outcome) => {
    const what = [clock.now().getTime(), windowMs, name, outcome, ...limits.map(({ counts }) => counts)];
    await redis.eval(finish, keys.length, ...keys, ...what).catch(() => {
      log.error('sign-in: Redis does not answer, and a try was not counted');
    });
  };
}
