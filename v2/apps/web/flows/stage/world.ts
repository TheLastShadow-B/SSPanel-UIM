import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { openDatabase, type Database } from '@panel/db';
import { salt } from './accounts.ts';
import { patienceMs } from '../../tools/steps.ts';
import { expect } from './expect.ts';
import { openLine, type Line } from './line.ts';

/** How long a flow may take, and the start of a server. Only for what hangs: the slowest flow needs a tenth of it. */
export const longestMs = 90_000;

/** What the panel of every world is called. */
export const panelName = 'Example Panel';
const start = resolve(import.meta.dirname, '../../../api/dev/main.ts');

const need = (key: string): string => {
  const found = process.env[key];
  if (!found) throw new Error(`${key} is not set: the flows need the servers for tests`);
  return found;
};

/** The real server with a database, a part of Redis, and a clock of its own. One flow at a time lives in it. */
export interface World {
  /** As a browser opens it, without a slash at the end. */
  readonly address: string;
  readonly database: Database;
  /** Between the browser and the server. */
  readonly server: Line;
  /** Between the server and Redis. */
  readonly redis: Line;
  /** How far the clock of the panel is ahead of the real one, in milliseconds. */
  readonly ahead: () => number;
  /** Moves the clock of the server. It runs on from there. */
  readonly pass: (milliseconds: number) => void;
  /** Everything as it was before the first flow. */
  readonly restore: () => Promise<void>;
  /** What the server has written since the last restore. */
  readonly log: () => string;
  readonly close: () => Promise<void>;
}

export async function openWorld({
  database: name,
  web,
  load,
  moment,
}: {
  readonly database: string;
  /** The folder with the built apps. */
  readonly web: string;
  /** Loaded by the server before it starts. */
  readonly load: string;
  /** When it is in this world at the start, in milliseconds. */
  readonly moment: number;
}): Promise<World> {
  const folder = mkdtempSync(join(tmpdir(), 'panel-flows-'));
  const clock = join(folder, 'now');
  let ahead = 0;
  const setClock = (milliseconds: number): void => {
    ahead = milliseconds;
    const text = (milliseconds / 1000).toFixed(3);
    // "+": it runs, so far ahead of the real one. In one step, so that nobody reads half a file
    writeFileSync(`${clock}.new`, `${milliseconds < 0 ? '' : '+'}${text}\n`);
    renameSync(`${clock}.new`, clock);
  };
  setClock(moment - Date.now());

  let port = 0;
  const server = await openLine(() => ({ host: '127.0.0.1', port }));
  const redis = await openLine(() => ({ host: need('PANEL_REDIS_HOST'), port: Number(need('PANEL_REDIS_PORT')) }));
  const databaseServer = { host: need('PANEL_DB_HOST'), port: Number(need('PANEL_DB_PORT')) };
  const login = { user: need('PANEL_DB_USER'), password: need('PANEL_DB_PASSWORD') };
  const address = `http://localhost:${server.port}`;
  const child = spawn(process.execPath, ['--import', load, start, clock], {
    env: {
      PATH: process.env['PATH'],
      PANEL_ENV: 'test',
      PANEL_KEY: randomBytes(16).toString('hex'),
      PANEL_BASE_URL: address,
      PANEL_NODE_API: 'false',
      PANEL_HTTP_PORT: '0',
      PANEL_WEB_DIR: web,
      PANEL_PASSWORD_SALT: salt,
      // each person of a flow has an address of their own, which the browser sends in X-Forwarded-For
      PANEL_TRUSTED_PROXIES: '127.0.0.1',
      PANEL_DB_HOST: databaseServer.host,
      PANEL_DB_PORT: String(databaseServer.port),
      PANEL_DB_NAME: name,
      PANEL_DB_USER: login.user,
      PANEL_DB_PASSWORD: login.password,
      PANEL_REDIS_HOST: '127.0.0.1',
      PANEL_REDIS_PORT: String(redis.port),
      PANEL_REDIS_USER: process.env['PANEL_REDIS_USER'],
      PANEL_REDIS_PASSWORD: process.env['PANEL_REDIS_PASSWORD'],
      // longer than any flow: what waits for the line to Redis while that is held must not give up by itself
      PANEL_REDIS_READ_TIMEOUT: String((2 * longestMs) / 1000),
      PANEL_REDIS_PREFIX: `${need('PANEL_REDIS_PREFIX')}flows-${randomBytes(6).toString('hex')}:`,
    },
  });
  // when the flows are stopped before their end
  process.once('exit', () => child.kill('SIGKILL'));
  const ended = new Promise<void>((done) => {
    child.on('exit', () => {
      done();
    });
  });
  let log = '';
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8').on('data', (text: string) => {
      log += text;
    });
  }
  const listening = async (): Promise<number> => {
    const deadline = Date.now() + longestMs;
    for (;;) {
      const [, found] = /"port":(\d+),"msg":"listening"/.exec(log) ?? [];
      if (found !== undefined) return Number(found);
      if (child.exitCode !== null || Date.now() > deadline) throw new Error(`the server does not start: ${log}`);
      await new Promise((done) => setTimeout(done, 20));
    }
  };
  const database = openDatabase({ server: databaseServer, ...login, name });

  /** Waits until the server says that all it needs answers. */
  const isWell = async (): Promise<void> => {
    const deadline = Date.now() + patienceMs;
    for (;;) {
      const answer = await fetch(`http://127.0.0.1:${port}/api/v1/health`).then((response) => response.text());
      if (answer.includes('"database":true,"redis":true')) return;
      if (Date.now() > deadline) throw new Error(`the server is not well: ${answer}`);
      await new Promise((done) => setTimeout(done, 50));
    }
  };

  /**
   * The server remembers the name of the panel, and when it read it. It reads it an hour before the flow here: then it
   * has the right one, and that hour is long enough ago for it to read the name anew with the first page of the flow.
   * So when it reads it again does not depend on what the flow before did, or how long that took.
   */
  const knowsItsName = async (): Promise<void> => {
    setClock(moment - 60 * 60 * 1000 - Date.now());
    const page = (): Promise<string> => fetch(`http://127.0.0.1:${port}/`).then((response) => response.text());
    await expect.poll(page, 'the page with the name of the panel').toContain(`<title>${panelName}</title>`);
  };

  const world: World = {
    address,
    database,
    server,
    redis: {
      ...redis,
      mend: async () => {
        await redis.mend();
        await isWell();
      },
    },
    ahead: () => ahead,
    pass: (milliseconds) => {
      setClock(ahead + milliseconds);
    },
    restore: async () => {
      server.release();
      redis.release();
      await server.mend();
      await world.redis.mend();
      await setSetting(database, 'app_name', panelName);
      await knowsItsName();
      setClock(moment - Date.now());
      log = '';
    },
    log: () => log,
    close: async () => {
      child.kill('SIGTERM');
      await Promise.all([ended, database.close(), server.cut(), redis.cut()]);
      rmSync(folder, { recursive: true, force: true });
    },
  };
  try {
    port = await listening();
    await world.restore();
  } catch (error) {
    child.kill('SIGKILL');
    throw error;
  }
  return world;
}

/** Changes a setting, the way the operator does. */
export async function setSetting(database: Database, item: string, value: string): Promise<void> {
  await database.unit().updateTable('config').set({ value }).where('item', '=', item).execute();
}
