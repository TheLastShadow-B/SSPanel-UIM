import { setTimeout } from 'node:timers/promises';
import { systemClock, type Clock } from '@panel/core';
import { startProgram } from '@panel/program';
import { NodeAddresses } from './access/node-address.ts';
import { createApp } from './app.ts';
import { loadConfig, secretsOf } from './config/config.ts';
import { features } from './features/index.ts';
import { PasswordQueue } from './passwords/queue.ts';
import { createRedis } from './redis/client.ts';
import { createHttpServer, listen, stop } from './server.ts';
import type { Services } from './services.ts';
import { authenticateBySession } from './sessions/authenticate.ts';
import { panelName } from './web/panel-name.ts';
import { createWeb, WebFolderError, type Web } from './web/web.ts';

async function readWeb(
  folder: string | undefined,
  name: () => Promise<string>,
  refuse: (message: string) => never,
): Promise<Web | undefined> {
  if (folder === undefined) return undefined;
  try {
    return await createWeb(folder, name);
  } catch (error) {
    if (!(error instanceof WebFolderError)) throw error;
    return refuse(`PANEL_WEB_DIR: ${error.message}`);
  }
}

/**
 * The server as a program: from reading its configuration to a clean stop. The time is the only thing it is handed.
 * Limits of requests do not follow it: their minute is a real one, also when a file moves the panel's clock.
 */
export async function run(clock: Clock): Promise<void> {
  const { config, log, database, refuse, fail, lookAtDatabase, endWith } = startProgram({
    name: 'panel-api',
    clock,
    load: loadConfig,
    secretsOf,
  });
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
  const web = await readWeb(config.webFolder, panelName(services), refuse);
  const server = createHttpServer(createApp(services, { features, ...(web && { web }) }), services);

  // the server starts without Redis and without the database too, and says so in its health answer
  const connected = redis.connect().catch(() => undefined);
  const tried = lookAtDatabase();
  // and the first requests should not be told that Redis is away only because the connection takes a moment
  await Promise.race([Promise.all([connected, tried]), setTimeout(1000, undefined, { ref: false })]);
  try {
    const port = await listen(server, config.http);
    log.info({ host: config.http.host, port }, 'listening');
  } catch (error) {
    fail(error, 'cannot listen');
  }

  endWith(async () => {
    await stop(server);
    redis.disconnect();
  });
}
