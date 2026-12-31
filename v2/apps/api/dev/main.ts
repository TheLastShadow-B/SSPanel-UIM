/**
 * The start for development: node apps/api/dev/main.ts <file of the clock>
 *
 * The same program as src/main.ts, with a clock that a file moves. Nothing in src/ knows this folder, and what is
 * delivered does not contain it, so the delivered program has no way to move its clock.
 */
import { run } from '../src/program.ts';
import { ClockError, fileClock } from './file-clock.ts';

const [file = ''] = process.argv.slice(2);
const clock = fileClock(file);
try {
  clock.now();
} catch (error) {
  if (!(error instanceof ClockError)) throw error;
  console.error(`panel-api: ${error.message}`);
  process.exit(1);
}
await run(clock);
