import { createHmac, randomUUID } from 'node:crypto';
import type { Clock } from '@panel/core';
import type { Redis } from 'ioredis';
import type { Config } from '../../config/config.ts';
import { ProblemError } from '../../errors/problem.ts';
import type { Log } from '../../log/log.ts';

const windowMs = 15 * 60 * 1000;
/** How many failures the window may hold: of one account from one address, of one account, from one address. */
const limits = [5, 20, 50];

/*
 * Each limit is a sorted set of failures with their times. A try is written down as a failure before the password
 * is looked at, in one step with the count, so requests at the same moment cannot all find room. If it was no
 * failure, it is taken out again.
 *
 * KEYS: the sets. ARGV: the time, the start of the window, its length, the name of this try, the limits.
 * Returns 0, or how many milliseconds it takes until there is room again.
 */
const enter = `
local wait = 0
for i, key in ipairs(KEYS) do
  redis.call('ZREMRANGEBYSCORE', key, '-inf', ARGV[2])
  local over = redis.call('ZCARD', key) - tonumber(ARGV[4 + i])
  if over >= 0 then
    local next = redis.call('ZRANGE', key, over, over, 'WITHSCORES')
    wait = math.max(wait, tonumber(next[2]) - tonumber(ARGV[2]))
  end
end
if wait > 0 then return wait end
for _, key in ipairs(KEYS) do
  redis.call('ZADD', key, ARGV[1], ARGV[4])
  redis.call('PEXPIRE', key, ARGV[3])
end
return 0`;

/** Takes tries out of every set: the one named, or all that the first set holds. */
const leave = `
local tries = ARGV[1] == '' and redis.call('ZRANGE', KEYS[1], 0, -1) or { ARGV[1] }
if #tries == 0 then return 0 end
for _, key in ipairs(KEYS) do redis.call('ZREM', key, unpack(tries)) end
return #tries`;

/** A try to sign in that counts as a failure until one of these is called. */
export interface Try {
  /** It was no failure, such as when the database went away. */
  takeBack(): Promise<void>;
  /** It succeeded: all failures of this account from this address are forgotten. */
  forgetFailures(): Promise<void>;
}

/**
 * Lets a try to sign in through, or refuses it with 429 when too many have failed. The email address is the one
 * that was typed, so an account that does not exist has the same limits as one that does. Without Redis nothing
 * can be counted, and nobody is let through.
 */
export async function countTry(
  {
    redis,
    clock,
    log,
    config,
  }: { readonly redis: Redis; readonly clock: Clock; readonly log: Log; readonly config: Config },
  email: string,
  address: string,
): Promise<Try> {
  // Redis learns neither the email address nor the network address
  const keys = [
    ['both', email, address],
    ['account', email],
    ['address', address],
  ].map(
    (parts) =>
      `sign-in:${createHmac('sha256', config.key)
        .update(JSON.stringify(['sign-in', ...parts]))
        .digest('hex')}`,
  );
  const name = randomUUID();
  const now = clock.now().getTime();
  let wait: unknown;
  try {
    wait = await redis.eval(enter, keys.length, ...keys, now, now - windowMs, windowMs, name, ...limits);
    if (typeof wait !== 'number') throw new TypeError('not the answer of the script');
  } catch (error) {
    log.error({ code: error instanceof Error ? error.name : 'unknown' }, 'sign-in: Redis does not answer');
    throw new ProblemError('unavailable', { headers: { 'retry-after': '5' } });
  }
  if (wait > 0) {
    // a clock that was set back can make it longer than the window
    const seconds = Math.ceil(Math.min(wait, windowMs) / 1000);
    throw new ProblemError('too_many_requests', { headers: { 'retry-after': String(seconds) } });
  }
  const takeOut = async (which: string): Promise<void> => {
    await redis.eval(leave, keys.length, ...keys, which).catch(() => {
      log.error('sign-in: a try stays counted as a failure for some minutes');
    });
  };
  return { takeBack: () => takeOut(name), forgetFailures: () => takeOut('') };
}
