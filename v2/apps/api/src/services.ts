import type { Clock } from '@panel/core';
import type { Database } from '@panel/db';
import type { Redis } from 'ioredis';
import type { Authenticate } from './access/principal.ts';
import type { Config } from './config/config.ts';
import type { Log } from './log/log.ts';

/** What the handlers work with. The program makes the real ones, a test passes in its own. */
export interface Services {
  readonly config: Config;
  readonly clock: Clock;
  /**
   * The time outside of the panel, which goes on also where `clock` stands still or was moved. Only for how long
   * something lasts, such as a limit of requests. Everything else asks `clock`.
   */
  readonly realTime: Clock;
  readonly log: Log;
  /** Adds the configured prefix to every key by itself. */
  readonly redis: Redis;
  /**
   * A handler does not open units of its own: `db` in its call is the one of the request. Only what several requests
   * share has its own, see `load/shared.ts`.
   */
  readonly database: Database;
  /** Without it nobody is signed in, and every route that is not public answers 401. */
  readonly authenticate?: Authenticate;
}
