import type { Clock } from '@panel/core';
import type { Database } from '@panel/db';
import type { Redis } from 'ioredis';
import type { NodeAddresses } from './access/node-address.ts';
import type { Authenticate } from './access/principal.ts';
import type { Config } from './config/config.ts';
import type { Log } from './log/log.ts';
import type { PasswordQueue } from './passwords/queue.ts';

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
   * A handler uses `db` of its call, unless it needs the newest state: `database.unit({ newest: true })`. What several
   * requests share has a unit of its own, see `load/shared.ts`.
   */
  readonly database: Database;
  readonly authenticate: Authenticate;
  /** Every check of a password goes through it. There is one for the whole program. */
  readonly passwordQueue: PasswordQueue;
  readonly nodeAddresses: NodeAddresses;
}
