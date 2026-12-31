/**
 * The clock of the running copy, from inside the panel's container:
 *
 *   node clock-command.ts now
 *   node clock-command.ts set <time> [--running]
 *
 * Both say what time the program itself has, taken from an answer of it, and fail when that is not the clock's.
 */
import { setTimeout as wait } from 'node:timers/promises';
import { ClockError, clockRuns, fileClock, readTime, setClock } from '@panel/api/dev/file-clock.ts';
import { need } from './environment.ts';
import { timeOfRequest } from './request-time.ts';

const file = need('PANEL_COPY_CLOCK');
const zone = need('PANEL_TIME_ZONE');

const local = (time: Date): string =>
  Temporal.Instant.fromEpochMilliseconds(time.getTime()).toString({ timeZone: zone, smallestUnit: 'second' });

/** Every answer carries a request id, and the id begins with the time that the program's clock had. */
async function programTime(): Promise<Date> {
  const response = await fetch(`${need('PANEL_COPY_URL')}/api/v1/health`, { signal: AbortSignal.timeout(5000) });
  await response.body?.cancel();
  return timeOfRequest(response.headers.get('x-request-id') ?? '');
}

async function main([command, time = '', ...rest]: readonly string[]): Promise<void> {
  if (command === 'set') {
    if (rest.some((one) => one !== '--running')) throw new ClockError(`unknown option for clock: ${rest.join(' ')}`);
    setClock(file, readTime(time, zone), { running: rest.includes('--running') });
    await wait(10);
  }
  const seen = await programTime();
  if (Math.abs(seen.getTime() - fileClock(file).now().getTime()) > 5000) {
    throw new ClockError(`the clock was moved, but the panel says ${local(seen)}`);
  }
  console.log(`the panel says ${local(seen)}, and its clock ${clockRuns(file) ? 'runs' : 'stands still'}`);
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  const reason = error instanceof ClockError ? error.message : 'the panel does not answer';
  console.error(`panel: ${reason}`);
  process.exitCode = 1;
}
