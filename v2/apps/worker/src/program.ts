import { healthTimes, type Clock } from '@panel/core';
import { startProgram } from '@panel/program';
import { loadConfig, secretsOf } from './config.ts';
import { repeat } from './repeat.ts';
import { createWorker } from './worker.ts';

const everyMs = healthTimes.look * 1000;
/** The row of the sender is held meanwhile, and the database ends a transaction that is idle for longer than an answer may take. */
const telegramLimitMs = (readTimeoutMs: number): number => Math.min(8000, readTimeoutMs / 2);

/** The worker as a program: from reading its configuration to a clean stop. The time is the only thing it is handed. */
export async function run(clock: Clock): Promise<void> {
  const { config, log, database, lookAtDatabase, endWith } = startProgram({
    name: 'panel-worker',
    clock,
    load: loadConfig,
    secretsOf,
  });
  const worker = createWorker({
    ...{ database, clock, log, zone: config.timeZone, telegramUrl: config.telegramUrl },
    telegramLimitMs: telegramLimitMs(config.database.readTimeoutMs),
    secrets: secretsOf(config),
  });
  // a Telegram that is slow does not hold up the rounds
  const sending = repeat(() => worker.send(), everyMs);
  const rounds = repeat(async () => {
    await worker.round();
    sending.now();
  }, everyMs);
  endWith(async () => {
    worker.stop();
    await Promise.all([rounds.stop(), sending.stop()]);
  });
  log.info({ seconds: everyMs / 1000 }, 'working');
  await lookAtDatabase();
}
