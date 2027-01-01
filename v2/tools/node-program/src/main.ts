import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { prepareDatabase } from './data.ts';
import { inFolder } from './environment.ts';
import { startFront } from './front.ts';
import { unsupported } from './nodes.ts';
import { beforeTheNodes } from './changes.ts';
import { isPanelThere } from './outage.ts';
import { scenario } from './scenario.ts';
import { found } from './steps.ts';
import { startTargets } from './target.ts';
import { Stopped, until } from './waiting.ts';

// One half of the run: everything that stands around one panel, and the order in which things happen. run.sh starts
// it once for each panel, and starts XrayR and the client programs when it says that their settings are there.

/** What XrayR says when it is to run a kind of node that it does not manage. */
function saidByTries(): void {
  const folder = inFolder('tries');
  if (!existsSync(folder)) return;
  for (const id of readdirSync(folder)) {
    const name = unsupported.find((node) => String(node.id) === id)?.name ?? id;
    const log = existsSync(inFolder('tries', id, 'log.txt'))
      ? readFileSync(inFolder('tries', id, 'log.txt'), 'utf8')
      : '';
    const failed = log.split('\n').find((line) => /panic|fatal|level=error|failed|unsupported|unknown/i.test(line));
    const text = /msg="((?:[^"\\]|\\.)*)"/.exec(failed ?? '')?.[1] ?? failed;
    found.unsupported[name] = text?.slice(0, 300) ?? (log ? 'starts' : 'was not tried');
  }
}

try {
  await prepareDatabase();
  writeFileSync(inFolder('database-ready'), '');
  await startTargets({ key: '/shared/key.pem', cert: '/shared/certificate.pem' });
  await startFront();
  await until('the panel is there', 60, isPanelThere);
  await beforeTheNodes();
  writeFileSync(inFolder('settings-ready'), '');
  await scenario();
} catch (error) {
  found.stopped = error instanceof Stopped ? error.message : String(error);
  console.error(error instanceof Stopped ? error.message : error);
} finally {
  saidByTries();
  writeFileSync(inFolder('results.json'), JSON.stringify(found));
}
// connections that somebody left open are nobody's concern any more
process.exit(found.stopped === undefined ? 0 : 1);
