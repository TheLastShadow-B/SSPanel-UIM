import { createHash } from 'node:crypto';
import type { Services } from '../services.ts';

/** How many requests of one sender count within a minute. */
export interface Limit {
  /** What is limited, such as `node-api-address`. */
  readonly name: string;
  /** Whose requests are counted together: an address or a key. Only its hash gets into Redis. */
  readonly who: string;
  /** This many are let through in a minute. The next one is refused. */
  readonly most: number;
}

const windowMs = 60_000;

/**
 * Goes through the limits in their order and stops at the first one that is used up. In one step, so that requests at
 * the same moment cannot get past a limit together. The expiry only tidies up: the time that counts is handed in.
 */
const count = `
  local now, window = tonumber(ARGV[1]), tonumber(ARGV[2])
  for i, key in ipairs(KEYS) do
    local began, used = unpack(redis.call('HMGET', key, 'began', 'used'))
    local fresh = not began or now - tonumber(began) >= window
    if not fresh and tonumber(used) >= tonumber(ARGV[i + 2]) then return 0 end
    if fresh then
      redis.call('HSET', key, 'began', ARGV[1], 'used', 1)
      redis.call('PEXPIRE', key, window)
    else
      redis.call('HINCRBY', key, 'used', 1)
    end
  end
  return 1`;

const keyOf = ({ name, who }: Limit): string => `limit:${name}:${createHash('sha256').update(who).digest('base64url')}`;

/**
 * Counts a request, and says whether it is within these limits. The minute of a limit begins with the first request
 * that it counts. A request that it refuses is not counted by it, nor by those behind it, so it makes nothing longer;
 * the limits before it have counted the request. Throws when Redis does not answer.
 */
export async function withinLimits(
  { redis, realTime }: Pick<Services, 'redis' | 'realTime'>,
  limits: readonly Limit[],
): Promise<boolean> {
  const answer = await redis.eval(
    count,
    limits.length,
    ...limits.map(keyOf),
    realTime.now().getTime(),
    windowMs,
    ...limits.map(({ most }) => most),
  );
  return answer === 1;
}
