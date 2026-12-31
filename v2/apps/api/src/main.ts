import { systemClock } from '@panel/core';
import { openDatabase, type Database } from '@panel/db';
import { createApp } from './app.ts';
import { ConfigError, loadConfig, type Config } from './config/config.ts';
import { features } from './features/index.ts';
import { describeFailure } from './log/failure.ts';
import { createLog } from './log/log.ts';
import { createRedis } from './redis/client.ts';
import { createHttpServer, listen, stop } from './server.ts';
import type { Services } from './services.ts';

function readConfig(): Config {
  try {
    return loadConfig(process.env);
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    console.error(`panel-api: the configuration is not valid\n${error.message}`);
    process.exit(1);
  }
}

const config = readConfig();
const log = createLog(systemClock, config.logLevel);

function fail(error: unknown, message: string): never {
  const secrets = [config.key, config.nodeApi.key, config.database.password, config.redis.login?.password];
  log.fatal(
    {
      error: describeFailure(
        error,
        secrets.filter((one) => one !== undefined),
      ),
    },
    message,
  );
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
const services: Services = { config, clock: systemClock, log, redis, database };
const server = createHttpServer(createApp(services, { features }), services);

// the server starts without Redis and without the database too, and says so in its health answer
redis.connect().catch(() => undefined);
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
  await database.close();
  log.info('stopped');
};
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    void end(signal);
  });
}
