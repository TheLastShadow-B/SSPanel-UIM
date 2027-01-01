import type { DynamicRate } from '@panel/core';
import { localTime, makeDataset } from '@panel/dataset';
import {
  baselineFiles,
  DatabaseError,
  inSession,
  loadDataset,
  migrate,
  readMigrations,
  type DatabaseOptions,
  type Dataset,
} from '@panel/db/tools';
import { setTimeout as wait } from 'node:timers/promises';
import { customers, passwordOf, shared, tokenOf, uuidOf, type TestCustomer } from './customers.ts';
import { database, environment } from './environment.ts';
import { nodeCalled, nodes, portOf, serverOf, unsupported, type TestNode } from './nodes.ts';
import { targetPort } from './target.ts';

type Row = Readonly<Record<string, string | null>>;
/** One connection to the database. */
export type Session = Parameters<Parameters<typeof inSession>[1]>[0];

const given = makeDataset(1, 'small');

/** A row of the usual made-up data, to start from: it has every column. */
function usual(table: string, id: string): Row {
  const found = given.tables.find((one) => one.table === table);
  const row = found?.rows.find((values) => values[found.columns.indexOf('id')] === id);
  if (!found || !row) throw new Error(`the dataset has no row ${id} in ${table}`);
  return Object.fromEntries(found.columns.map((column, index) => [column, row[index] ?? null]));
}

const isDynamic = (rate: string | DynamicRate): rate is DynamicRate => typeof rate !== 'string';

function rateColumns(rate: string | DynamicRate): Row {
  if (!isDynamic(rate)) return { traffic_rate: rate, is_dynamic_rate: '0' };
  return {
    traffic_rate: '9.00',
    is_dynamic_rate: '1',
    dynamic_rate_type: rate.curve === 'linear' ? '1' : '0',
    dynamic_rate_config: JSON.stringify({
      max_rate: rate.highest,
      max_rate_time: rate.highestAt,
      min_rate: rate.lowest,
      min_rate_time: rate.lowestAt,
    }),
  };
}

const nodeRow = ({
  id,
  name,
  sort,
  settings,
  rate,
  speedLimit,
  level = 1,
}: Pick<TestNode, 'id' | 'name' | 'sort' | 'settings' | 'rate' | 'speedLimit'> & { level?: number }): Row => ({
  ...usual('node', '7'),
  id: String(id),
  name,
  server: serverOf(id),
  password: `made-up-node-${id}`,
  custom_config: JSON.stringify(settings),
  sort: String(sort),
  type: '1',
  node_class: String(level),
  node_group: '1',
  node_speedlimit: String(speedLimit),
  node_bandwidth: '0',
  node_bandwidth_limit: '0',
  node_heartbeat: '0',
  // the panel lets nodes in by their address
  ipv4: environment.nodeAddress,
  ...rateColumns(rate),
});

const day = 86_400;
export const customerRow = ({ id, name, values }: TestCustomer): Row => ({
  ...usual('user', '2'),
  id: String(id),
  user_name: `Customer ${id}`,
  email: `customer-${id}@example.com`,
  remark: name,
  passwd: passwordOf(id),
  uuid: uuidOf(id),
  api_token: `made-up-api-token-${id}`,
  u: '0',
  d: '0',
  transfer_today: '0',
  transfer_total: '0',
  is_banned: '0',
  is_admin: '0',
  class: '1',
  node_group: '1',
  node_iplimit: '0',
  node_speedlimit: '0',
  transfer_enable: String(100n * 1024n ** 3n),
  class_expire: localTime(Date.now() / 1000 + 30 * day),
  ...shared,
  ...values,
});

/** The nodes that also measure how long a connection to somewhere takes. */
export const probing: readonly TestNode[] = [nodeCalled('VMess TCP'), nodeCalled('Trojan TCP TLS')];

const rows: Readonly<Record<string, readonly Row[]>> = {
  node: [
    ...nodes.map(nodeRow),
    ...unsupported.map(({ settings, ...node }) =>
      nodeRow({
        ...node,
        settings: { offset_port_node: String(portOf(node.id)), ...settings },
        rate: '1.00',
        speedLimit: 0,
        // above everybody: an app that does not manage such a node either would take nothing of the file
        level: 9,
      }),
    ),
  ],
  user: customers.map(customerRow),
  link: customers.map(({ id }) => ({ id: String(id), token: tokenOf(id), userid: String(id) })),
  detect_list: [
    { id: '1', name: 'nobody', text: 'nobody opens this', regex: String.raw`nobody\.example\.com`, type: '1' },
    { id: '2', name: 'forbidden', text: 'not allowed', regex: String.raw`forbidden\.example\.com`, type: '1' },
  ],
  tcp_probe: probing.map(({ id }) => ({ node_id: String(id), enabled: '1', threshold_ms: '250', group_id: '1' })),
  tcp_probe_group: [usual('tcp_probe_group', '1')],
  tcp_probe_target: [
    { ...usual('tcp_probe_target', '1'), ip: environment.labAddress, port: String(targetPort), group_id: '1' },
  ],
};

/** The whole content of the database: the usual settings of the panel, these rows, and nothing else. */
function dataset(): Dataset {
  return {
    tables: given.tables.map(({ table, columns, rows: usualRows }) => {
      if (table === 'config') {
        const [item, value] = [columns.indexOf('item'), columns.indexOf('value')];
        // the log of hours is off by default, and is one more place where traffic is written down
        return {
          table,
          columns,
          rows: usualRows.map((row) =>
            row[item] === 'traffic_log' ? row.map((text, at) => (at === value ? '1' : text)) : row,
          ),
        };
      }
      const own = rows[table] ?? [];
      const names = Object.keys(own[0] ?? {});
      return { table, columns: names, rows: own.map((row) => names.map((name) => row[name] ?? null)) };
    }),
  };
}

/** All nodes are on one address here and ask every few seconds, which is more than the limits let through. */
const limits = { rate_limit_webapi_ip: 100_000, rate_limit_webapi: 100_000, rate_limit_sub_ip: 100_000 };

async function untilItAnswers(options: DatabaseOptions): Promise<void> {
  for (let tries = 0; ; tries++) {
    try {
      await inSession(options, (session) => session.value('SELECT 1'));
      return;
    } catch (error) {
      if (!(error instanceof DatabaseError) || tries > 300) throw error;
      await wait(100);
    }
  }
}

/** Fills the database. The new panel's is made as it will be: the old tables, the data, and then the migrations. */
export async function prepareDatabase(): Promise<void> {
  await untilItAnswers(database);
  if (environment.side === 'old') {
    await loadDataset(database, dataset());
    return;
  }
  const files = baselineFiles();
  await inSession(
    database,
    async (session) => {
      await session.run(files['schema.sql']);
      await session.run(files['data.sql']);
    },
    { scripts: true },
  );
  await loadDataset(database, dataset());
  await migrate(database, { files: readMigrations() });
  await inSession(database, async (session) => {
    for (const [item, value] of Object.entries(limits)) {
      await session.run('UPDATE config SET value = ? WHERE item = ?', [String(value), item]);
    }
  });
}
