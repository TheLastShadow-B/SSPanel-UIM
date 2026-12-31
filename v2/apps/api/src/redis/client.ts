import { readFileSync } from 'node:fs';
import { Redis } from 'ioredis';
import type { Config } from '../config/config.ts';
import type { Log } from '../log/log.ts';

/**
 * The connection to Redis. It connects when asked to, reconnects by itself, and adds the configured prefix
 * to every key. While there is no connection a command fails at once instead of waiting for one.
 */
export function createRedis(
  { server, db, login, prefix, connectTimeoutMs, readTimeoutMs, tls }: Config['redis'],
  log: Log,
): Redis {
  const redis = new Redis({
    ...('socket' in server ? { path: server.socket } : server),
    db,
    ...(login && { password: login.password, ...(login.user !== undefined && { username: login.user }) }),
    ...(tls && { tls: tls.caFile === undefined ? {} : { ca: readFileSync(tls.caFile) } }),
    keyPrefix: prefix,
    connectTimeout: connectTimeoutMs,
    commandTimeout: readTimeoutMs,
    lazyConnect: true,
    enableOfflineQueue: false,
    maxRetriesPerRequest: 0,
  });
  let failing = false;
  redis.on('error', (error: Error) => {
    // one line when it stops answering, not one for each attempt to reach it again
    if (!failing) log.error({ code: 'code' in error ? error.code : error.name }, 'Redis does not answer');
    failing = true;
  });
  redis.on('ready', () => {
    if (failing) log.info('Redis answers again');
    failing = false;
  });
  return redis;
}
