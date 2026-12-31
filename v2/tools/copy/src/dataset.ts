import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { baselineVersion, DatasetError, type Dataset } from '@panel/db/tools';
import { z } from 'zod';

type Row = Readonly<Record<string, string | null>>;
type Table = Dataset['tables'][number];

/** One table from rows that all have the same columns. */
function table(name: string, rows: readonly Row[]): Table {
  const columns = Object.keys(rows[0] ?? {});
  return { table: name, columns, rows: rows.map((row) => columns.map((column) => row[column] ?? null)) };
}

const text = z.union([z.string(), z.number()]).transform(String);
const settingsFile = z.array(
  z.object({ item: text, value: text, class: text, is_public: text, type: text, default: text, mark: text }),
);

/** Every setting of the old panel with its first value, as `xcat Tool importSetting` writes them. */
function config(): Table {
  const file = resolve(import.meta.dirname, '../../../../config/settings.json');
  const settings = settingsFile.parse(JSON.parse(readFileSync(file, 'utf8')));
  const version = {
    item: 'db_version',
    value: baselineVersion,
    class: '',
    is_public: '0',
    type: 'int',
    default: '',
    mark: '',
  };
  return table('config', [version, ...settings.filter(({ item }) => item !== 'db_version')]);
}

const gigabyte = 1024 ** 3;

const customer = (id: number, name: string, more: Row = {}): Row => ({
  id: String(id),
  user_name: name,
  email: `customer${id}@example.com`,
  // no password has this hash: nobody can sign in with this data yet
  pass: 'none',
  passwd: `made-up-node-password-${id}`,
  uuid: `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`,
  u: String(id * gigabyte),
  d: String(id * 9 * gigabyte),
  transfer_enable: String(1024 * gigabyte),
  port: String(10_000 + id),
  money: '0.00',
  is_admin: '0',
  is_banned: '0',
  node_iplimit: '0',
  class: '1',
  class_expire: '2036-01-01 00:00:00',
  api_token: `made-up-api-token-${id}`,
  ...more,
});

const node = (id: number, name: string, sort: number, customConfig: object, more: Row = {}): Row => ({
  id: String(id),
  name,
  type: '1',
  server: `node${id}.example.com`,
  custom_config: JSON.stringify({ offset_port_node: '443', offset_port_user: '443', ...customConfig }),
  sort: String(sort),
  traffic_rate: '1.00',
  node_class: '0',
  ipv4: `192.0.2.${id}`,
  password: `made-up-node-secret-${id}`,
  ...more,
});

const reality = {
  dest: 'www.example.com:443',
  server_names: ['www.example.com'],
  private_key: 'made-up-private-key',
  short_ids: ['0123456789abcdef'],
};

/** A few nodes and customers, enough to look at and to try the stand-in node with. */
const small = (): Dataset => ({
  tables: [
    config(),
    table('user', [
      customer(1, '管理员', { is_admin: '1' }),
      customer(2, '林小雨', { money: '36.50' }),
      customer(3, 'Alex', { node_iplimit: '5' }),
      customer(4, '王磊'),
      customer(5, '到期的客户', { class_expire: '2026-01-31 23:59:59' }),
      customer(6, '流量用完的客户', { transfer_enable: String(10 * gigabyte) }),
      customer(7, '停用的客户', { is_banned: '1' }),
    ]),
    table('node', [
      node(1, '香港 01', 12, { security: 'reality', flow: 'xtls-rprx-vision', 'reality-opts': reality }),
      node(2, '日本 01', 15, { host: 'node2.example.com', Hy2Opts: { up_mbps: 100, down_mbps: 500 } }),
      node(3, '新加坡 01', 14, { host: 'node3.example.com' }, { traffic_rate: '1.50' }),
      node(4, '美国 01', 1, { method: '2022-blake3-aes-128-gcm' }, { node_class: '1' }),
      node(5, '停用的节点', 14, { host: 'node5.example.com' }, { type: '0' }),
    ]),
    table('detect_list', [
      { id: '1', name: '示例规则', text: 'example.net', regex: '(.*\\.)?example\\.net', type: '1' },
      { id: '2', name: '示例规则二', text: 'example.org', regex: '(.*\\.)?example\\.org', type: '1' },
    ]),
    table('tcp_probe_target', [
      { id: '1', carrier: 'telecom', label: '电信 示例', ip: '198.51.100.1', port: '443', group_id: '1' },
      { id: '2', carrier: 'mobile', label: '移动 示例', ip: '198.51.100.2', port: '443', group_id: '1' },
      { id: '3', carrier: 'unicom', label: '联通 示例', ip: '198.51.100.3', port: '443', group_id: '1' },
    ]),
    table('tcp_probe', [
      { node_id: '1', enabled: '1', threshold_ms: '250', group_id: '1' },
      { node_id: '2', enabled: '1', threshold_ms: '250', group_id: '1' },
    ]),
  ],
});

/** What a copy starts with. The one line to change when the big generator in v2/tools/dataset is there. */
export const copyDataset = (): Dataset => small();

/** The same data, with the panel's mails going to the mailbox and nowhere else, whatever the settings in it say. */
export function withMailbox({ tables }: Dataset, host: string, port: number): Dataset {
  const given = tables.find((one) => one.table === 'config');
  if (!given) throw new DatasetError('the dataset must hold the table config');
  const mail: Readonly<Record<string, string>> = {
    email_driver: 'smtp',
    smtp_host: host,
    smtp_port: String(port),
    smtp_username: '',
    smtp_password: '',
    smtp_name: 'Panel',
    smtp_sender: 'panel@example.com',
    smtp_ssl: '0',
    smtp_bbc: '',
  };
  const { columns } = given;
  const item = columns.indexOf('item');
  const others = given.rows.filter((row) => !Object.hasOwn(mail, row[item] ?? ''));
  const known = new Map(given.rows.map((row) => [row[item], row]));
  const own = Object.entries(mail).map(([name, value]) =>
    columns.map((column, i) => {
      if (column === 'item') return name;
      if (column === 'value') return value;
      // the number of a new row is one that no other has
      if (column === 'id') return known.get(name)?.[i] ?? String(9_000_000 + Object.keys(mail).indexOf(name));
      return known.get(name)?.[i] ?? (column === 'is_public' ? '0' : '');
    }),
  );
  return { tables: tables.map((one) => (one === given ? { ...given, rows: [...others, ...own] } : one)) };
}
