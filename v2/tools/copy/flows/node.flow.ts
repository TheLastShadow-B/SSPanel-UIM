import { inSession, loadDataset, type DatabaseOptions } from '@panel/db/tools';
import { runNodes, type Exchange } from '@panel/node';
import { expect, test } from 'vitest';
import { copyDataset } from '../src/dataset.ts';
import { need } from '../src/environment.ts';

// The new panel does not answer nodes yet, so the stand-in is tried on the reference panel, with the data of the copy.
const host = `panel-${need('PANEL_SLOT')}-ref-web`;
const database: DatabaseOptions = {
  server: { host, port: 3306 },
  user: 'sspanel',
  password: 'reference',
  name: 'sspanel',
};
const count = async (sql: string): Promise<number> =>
  Number(await inSession(database, (session) => session.value(`SELECT COUNT(*) FROM ${sql}`)));

test('the stand-in node does two cycles with the reference panel, the second with 304', async () => {
  // its settings stay: they are those of the old panel's own import
  const tables = copyDataset().tables.filter(({ table }) => table !== 'config');
  await loadDataset(database, { tables });

  const said: Exchange[] = [];
  const good = await runNodes({
    panel: { url: `http://${host}`, host: 'panel.example.com', key: 'reference-node-key' },
    nodes: [1, 2, 3, 4],
    cycles: 2,
    seed: 1,
    // where check-copy.sh lets the clock of the reference panel stand still
    now: () => new Date('2026-03-01T01:30:00Z'),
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
  expect(await count('user WHERE transfer_total > 0')).toBeGreaterThan(1);
  expect(await count('node WHERE node_bandwidth > 0 AND node_heartbeat > 0')).toBe(4);
  expect(await count('online_log')).toBeGreaterThan(1);
  expect(await count('detect_log')).toBeGreaterThan(0);
  expect(await count('tcp_probe_round')).toBe(2);
});
