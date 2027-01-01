import { describe, expect, test } from 'vitest';
import { inSession, type Row } from '../connection/session.ts';
import { testDatabase } from '../testing/test-database.ts';
import { parseDataset, type DatasetTable } from './dataset.ts';
import { loadDataset } from './load.ts';

const { options } = await testDatabase();
const rows = (sql: string): Promise<readonly Row[]> => inSession(options, (session) => session.rows(sql));

const users = (count: number): DatasetTable => ({
  table: 'user',
  columns: [
    'id',
    'user_name',
    'email',
    'pass',
    'passwd',
    'uuid',
    'transfer_total',
    'port',
    'money',
    'class_expire',
    'api_token',
  ],
  rows: Array.from({ length: count }, (_, i) => [
    String(i),
    `O'Brien \\ "${i}" 名字 🐰\n`,
    `user${i}@example.com`,
    'p',
    `passwd${i}`,
    `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
    '18446744073709551615',
    '1024',
    '-0.10',
    '2026-03-29 02:30:00',
    `token${i}`,
  ]),
});
const traffic: DatasetTable = {
  table: 'hourly_usage',
  columns: ['id', 'date', 'usage'],
  rows: [['7', '0000-00-00', '{"a": 1}']],
};

test('50,000 rows are read back as they were written, and a second time gives the same database', async () => {
  const dataset = { tables: [users(50_000), traffic, { table: 'invoice', columns: [], rows: [] }] };
  const state = () =>
    rows('CHECKSUM TABLE user, hourly_usage, invoice EXTENDED').then(async (sums) => [
      ...sums.map((row) => row['Checksum']),
      ...(await rows(`SELECT auto_increment FROM information_schema.tables
        WHERE table_schema = DATABASE() AND table_name IN ('user', 'hourly_usage', 'invoice') ORDER BY table_name`)),
    ]);
  const start = performance.now();
  const loaded = await loadDataset(options, dataset);
  const seconds = (performance.now() - start) / 1000;
  console.log(`50,001 rows in ${seconds.toFixed(1)} s`);
  // about three seconds alone; the test machine is shared, and four runs at once have taken ten
  expect(seconds).toBeLessThan(20);
  expect(loaded).toEqual({ rows: 50_001, untouched: ['config', 'tcp_probe_group', 'tcp_probe_source'] });

  const { columns, rows: written } = users(50_000);
  const read = await rows(
    `SELECT ${columns.map((name) => `CAST(\`${name}\` AS CHAR) AS \`${name}\``).join(', ')} FROM user ORDER BY user.id`,
  );
  expect(read.map((row) => Object.values(row))).toEqual(written);
  expect(await rows('SELECT id, date, `usage` FROM hourly_usage')).toEqual([
    { id: '7', date: '0000-00-00', usage: '{"a": 1}' },
  ]);

  const before = await state();
  await inSession(options, (session) => session.run('INSERT INTO invoice (user_id) VALUES (1)'));
  await inSession(options, (session) => session.run('UPDATE user SET class = 9 WHERE id < 100'));
  await loadDataset(options, dataset);
  expect(await state()).toEqual(before);
}, 60_000);

describe('a dataset is refused', () => {
  test.each([
    [{}, 'tables is not a list'],
    [{ tables: [{ table: 'user', columns: ['id'], rows: [[1]] }] }, 'row 1 of user holds something else than text'],
    [{ tables: [{ table: 'user', columns: ['id'], rows: [['1', '2']] }] }, 'row 1 of user does not have one value'],
    [{ tables: [traffic, traffic] }, 'hourly_usage is there twice'],
  ])('because of its form: %j', (value, message) => {
    expect(() => parseDataset(value)).toThrow(message);
  });

  test.each([
    [{ table: 'nothing', columns: [], rows: [] }, 'the database has no nothing'],
    [{ table: 'user', columns: ['nothing'], rows: [] }, 'the database has no user.nothing'],
    [{ table: 'config', columns: ['item', 'value'], rows: [['a', 'b']] }, 'config must have the item db_version'],
    [
      { table: 'user_money_log', columns: ['amount'], rows: [['1.005']] },
      'user_money_log has a value that the database had to change',
    ],
    [
      { table: 'user_money_log', columns: ['amount'], rows: [['secret']] },
      /^the database refused: ER_\w+ \(\d+, amount\)$/,
    ],
  ])('because the database cannot hold it: %j', async (table, message) => {
    await expect(loadDataset(options, { tables: [table] })).rejects.toThrow(message);
  });
});
