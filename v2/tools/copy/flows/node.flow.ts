import { inSession, loadDataset, type DatabaseOptions } from '@panel/db/tools';
import { runNodes, type Exchange } from '@panel/node';
import { expect, test } from 'vitest';
import { copyDataset, copyMoment } from '../src/dataset.ts';
import { need } from '../src/environment.ts';

// The new panel does not answer nodes yet, so the stand-in is tried on the reference panel, with the data of the copy.
const host = `panel-${need('PANEL_SLOT')}-ref-web`;
const database: DatabaseOptions = {
  server: { host, port: 3306 },
  user: 'sspanel',
  password: 'reference',
  name: 'sspanel',
};
const number = async (sql: string): Promise<number> =>
  Number(await inSession(database, (session) => session.value(`SELECT ${sql}`)));

/** One node of each kind: VMess, VLESS, Trojan and Hysteria 2. */
const nodes = [5, 6, 7, 8];
/** What the reports of nodes add to. The data has some of each already. */
const reported = async () => ({
  traffic: await number('SUM(transfer_total) FROM user'),
  addresses: await number('COUNT(*) FROM online_log'),
  detections: await number('COUNT(*) FROM detect_log'),
  measurements: await number('COUNT(*) FROM tcp_probe_round'),
});

test('the stand-in node does two cycles with the reference panel, the second with 304', async () => {
  // its settings stay: they are those of the old panel's own import
  const tables = copyDataset().tables.filter(({ table }) => table !== 'config');
  await loadDataset(database, { tables });
  // whoever reaches a limit leaves the list of customers, which is then a new one: here nobody does
  await inSession(database, (session) => session.run('UPDATE user SET node_iplimit = 0, transfer_enable = 1 << 60'));
  const before = await reported();

  const said: Exchange[] = [];
  const good = await runNodes({
    panel: { url: `http://${host}`, host: 'panel.example.com', key: 'reference-node-key' },
    nodes,
    cycles: 2,
    seed: 1,
    // where check-copy.sh lets the clock of the reference panel stand still
    now: copyMoment,
    report: (exchange) => said.push(exchange),
  });
  expect(said.filter(({ failure }) => failure !== undefined)).toEqual([]);
  expect(good).toBe(true);

  const read = (cycle: number): (number | undefined)[] =>
    said
      .filter((one) => one.cycle === cycle && one.method === 'GET' && !one.path.endsWith('/tcp-probe'))
      .map((one) => one.status);
  expect(read(1)).toEqual(Array.from({ length: 12 }, () => 200));
  expect(read(2)).toEqual(Array.from({ length: 12 }, () => 304));

  // what the panel wrote down
  const after = await reported();
  expect(after.traffic).toBeGreaterThan(before.traffic);
  expect(after.addresses).toBeGreaterThan(before.addresses);
  expect(after.detections).toBeGreaterThan(before.detections);
  // of nodes 5 and 6: node 7 has one of this very minute already, and node 8 has nothing to measure
  expect(after.measurements).toBe(before.measurements + 2);
  const heard = `node WHERE id IN (${nodes.join()}) AND node_heartbeat = ${copyMoment().getTime() / 1000}`;
  expect(await number(`COUNT(*) FROM ${heard}`)).toBe(nodes.length);
});
