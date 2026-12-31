import type { Clock } from '@panel/core';
import type { Redis } from 'ioredis';
import type { Authenticate } from './access/principal.ts';
import type { Config } from './config/config.ts';
import type { Log } from './log/log.ts';

/** Whether something that the panel depends on answers. It rejects when it does not. */
export interface Probe {
  ping(): Promise<unknown>;
}

/** What the handlers work with. main.ts makes the real ones, a test passes in its own. */
export interface Services {
  readonly config: Config;
  readonly clock: Clock;
  readonly log: Log;
  /** Adds the configured prefix to every key by itself. */
  readonly redis: Redis;
  readonly database: Probe;
  /** Without it nobody is signed in, and every route that is not public answers 401. */
  readonly authenticate?: Authenticate;
}
