import { Redis } from 'ioredis';
import type { Config } from '../config/config.ts';
import type { Log } from '../log/log.ts';

/** A short word for what went wrong. The message of an error is not logged: it can hold what was sent. */
function codeOf(error: Error): string {
  if ('code' in error && typeof error.code === 'string') return error.code;
  // an answer of the server begins with its kind, such as WRONGPASS
  const kind = error.name === 'ReplyError' ? /^[A-Z]{3,}\b/.exec(error.message)?.[0] : undefined;
  return kind ?? error.name;
}

/** Whether the server would not change to the configured database. */
const isWrongDatabase = (error: Error): boolean =>
  error.name === 'ReplyError' &&
  'command' in error &&
  typeof error.command === 'object' &&
  error.command !== null &&
  'name' in error.command &&
  error.command.name === 'select';

const noAnswer = (): Error => Object.assign(new Error('Redis gave no answer in time'), { code: 'ENOANSWER' });

/**
 * The connection to Redis. It connects when asked to, reconnects by itself, and adds the configured prefix
 * to every key. While there is no connection a command fails at once instead of waiting for one.
 *
 * Nothing waits without end for a server that is silent. A connection that is not ready in time is given up, and so is
 * one on which an answer did not come, so that only those wait who asked before that was known.
 */
export function createRedis(
  { server, db, login, prefix, connectTimeoutMs, readTimeoutMs, tls }: Config['redis'],
  log: Log,
): Redis {
  const redis = new Redis({
    ...('socket' in server ? { path: server.socket } : server),
    db,
    ...(login && { password: login.password, ...(login.user !== undefined && { username: login.user }) }),
    ...(tls && { tls: tls.authority === undefined ? {} : { ca: tls.authority } }),
    keyPrefix: prefix,
    connectTimeout: connectTimeoutMs,
    commandTimeout: readTimeoutMs,
    socketTimeout: readTimeoutMs,
    lazyConnect: true,
    enableOfflineQueue: false,
    maxRetriesPerRequest: 0,
  });

  // the client's own limit ends when the line is open, which a silent server can manage
  let opening: NodeJS.Timeout | undefined;
  redis.on('connecting', () => {
    clearTimeout(opening);
    opening = setTimeout(() => {
      if (redis.status === 'connect') redis.stream.destroy(noAnswer());
    }, connectTimeoutMs);
  });
  for (const event of ['ready', 'close', 'end']) {
    redis.on(event, () => {
      clearTimeout(opening);
    });
  }

  let failing = false;
  redis.on('error', (error: Error) => {
    // one line when it stops answering, not one for each attempt to reach it again
    const why = isWrongDatabase(error) ? ': it refuses the database of PANEL_REDIS_DB' : '';
    if (!failing) log.error({ code: codeOf(error) }, `Redis does not answer${why}`);
    failing = true;
    // the client would go on in database 0, among the keys of somebody else
    if (isWrongDatabase(error)) redis.stream.destroy();
  });
  redis.on('ready', () => {
    if (failing) log.info('Redis answers again');
    failing = false;
  });
  return redis;
}
