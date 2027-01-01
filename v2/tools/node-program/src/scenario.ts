import { books, keepAnswers, measured, nodesAtTheEnd } from './at-the-end.ts';
import { untilReported } from './books.ts';
import { changes } from './changes.ts';
import { devices, firstTraffic, quiet, speeds, start } from './first-steps.ts';
import { failuresInLog } from './node-log.ts';
import { outage } from './outage.ts';
import { pointNames } from './results.ts';
import { found, point } from './steps.ts';

/** Everything that happens while XrayR runs, in this order. v2/docs/node-program.md tells it in words. */
export async function scenario(): Promise<void> {
  await start();
  const first = await firstTraffic();
  await speeds();
  await untilReported(3);
  await devices(first.devices);
  await quiet();
  await changes(first);
  await untilReported(3);
  await outage();

  await measured();
  keepAnswers();
  await nodesAtTheEnd();
  await books();
  const failures = failuresInLog();
  point('log', failures.length > 0 ? [`${failures.length} lines, such as: ${failures[0] ?? ''}`] : [], 'none');
  const unseen = pointNames.filter((name) => !found.points[name]);
  if (unseen.length > 0) throw new Error(`nobody looked at ${unseen.join(', ')}`);
}
