import { setTimeout } from 'node:timers/promises';
import { systemClock, type Clock } from '@panel/core';
import { openDatabase, type Database } from '@panel/db';
import { NodeAddresses } from './access/node-address.ts';
import { createApp } from './app.ts';
import { ConfigError, loadConfig, secretsOf, type Config } from './config/config.ts';
import { tryDatabase } from './config/database-start.ts';
import { features } from './features/index.ts';
import { describeFailure } from './log/failure.ts';
import { createLog } from './log/log.ts';
import { PasswordQueue } from './passwords/queue.ts';
import { createRedis } from './redis/client.ts';
import { createHttpServer, listen, stop } from './server.ts';
import type { Services } from './services.ts';
import { authenticateBySession } from './sessions/authenticate.ts';
import { panelName } from './web/panel-name.ts';
import { createWeb, WebFolderError, type Web } from './web/web.ts';

function refuseConfig(message: string): never {
  console.error(`panel-api: the configuration is not valid\n${message}`);
  process.exit(1);
}

function readConfig(): Config {
  try {
    return loadConfig(process.env);
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    refuseConfig(error.message);
  }
}

async function readWeb(folder: string | undefined, name: () => Promise<string>): Promise<Web | undefined> {
  if (folder === undefined) return undefined;
  try {
    return await createWeb(folder, name);
  } catch (error) {
    if (!(error instanceof WebFolderError)) throw error;
    refuseConfig(`PANEL_WEB_DIR: ${error.message}`);
  }
}

/**
 * The server as a program: from reading its configuration to a clean stop. The time is the only thing it is handed.
 * Limits of requests do not follow it: their minute is a real one, also when a file moves the panel's clock.
 */
export async function run(clock: Clock): Promise<void> {
  const config = readConfig();
  const log = createLog(clock, config.logLevel);

  function fail(error: unknown, message: string): never {
    log.fatal({ error: describeFailure(error, secretsOf(config)) }, message);
    process.exit(1);
  }
  process.on('uncaughtException', (error) => fail(error, 'an error that nothing caught'));

  function connectDatabase(): Database {
    try {
      return openDatabase(config.database);
    } catch (error) {
      fail(error, 'the settings of the database cannot be used');
    }
  }

  const database = connectDatabase();
  const redis = createRedis(config.redis, log);
  const authenticate = authenticateBySession({ config, clock, database });
  const services: Services = {
    config,
    clock,
    realTime: systemClock,
    log,
    redis,
    database,
    authenticate,
    passwordQueue: new PasswordQueue(systemClock),
    nodeAddresses: new NodeAddresses(database, systemClock),
  };
  const web = await readWeb(config.webFolder, panelName(services));
  const server = createHttpServer(createApp(services, { features, ...(web && { web }) }), services);

  // the server starts without Redis and without the database too, and says so in its health answer
  const connected = redis.connect().catch(() => undefined);
  // only what no waiting can mend stops it, also when the database says so later than this
  const tried = tryDatabase(config.database, log).catch((error: unknown) => {
    if (error instanceof ConfigError) refuseConfig(error.message);
    throw error;
  });
  // and the first requests should not be told that Redis is away only because the connection takes a moment
  await Promise.race([Promise.all([connected, tried]), setTimeout(1000, undefined, { ref: false })]);
  try {
    const port = await listen(server, config.http);
    log.info({ host: config.http.host, port }, 'listening');
  } catch (error) {
    fail(error, 'cannot listen');
  }

  let stopping = false;
  const end = async (signal: string): Promise<void> => {
    if (stopping) return;
    stopping = true;
    log.info({ signal }, 'stopping');
    await stop(server);
    redis.disconnect();
    const cut = await database.close();
    if (cut > 0)
      log.warn({ connections: cut }, 'the database gave no answer on these connections, so they were cut off');
    log.info('stopped');
  };
  for (const signal of ['SIGTERM', 'SIGINT']) {
    process.on(signal, () => {
      void end(signal);
    });
  }
}
