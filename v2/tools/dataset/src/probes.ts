import { moment } from './moment.ts';
import type { Row } from './table.ts';

/**
 * Nodes measure how long it takes to open a connection to the targets of their group. Group 1 is the one that the
 * old migrations make.
 */
const groupsByHand: readonly (readonly [id: number, name: string, url?: string])[] = [
  [1, '默认'],
  [2, '中转 "relay"'],
  [3, 'no targets'],
  // nothing fetches this address while recording: only the job that runs every five minutes does
  [4, 'from an address', 'https://www.example.com/targets.txt'],
];

type Carrier = 'telecom' | 'unicom' | 'mobile';
type Target = readonly [group: number, carrier: Carrier, label: string, ip: string, port: number];
const targetsByHand: readonly Target[] = [
  [1, 'telecom', '北京电信', '192.0.2.101', 80],
  [1, 'telecom', '上海电信 "2"', '192.0.2.102', 443],
  [1, 'unicom', 'Unicom / 广州', '192.0.2.103', 65_535],
  [1, 'mobile', '广州移动 🐰', '192.0.2.104', 1],
  [2, 'mobile', 'relay entry', '192.0.2.101', 80],
  ...Array.from({ length: 13 }, (_, index): Target => [
    4,
    (['telecom', 'unicom', 'mobile'] as const)[index % 3] ?? 'telecom',
    `192.0.2.${111 + index}:8443`,
    `192.0.2.${111 + index}`,
    8443,
  ]),
];

/** One more group, and what it measures. */
const manyTargets = 5;
const more = (count: number): readonly Target[] =>
  Array.from({ length: count }, (_, index) => [
    manyTargets,
    'telecom',
    `target ${index + 1}`,
    '192.0.2.130',
    1000 + index,
  ]);

/** Which node measures what. A node that is not here has never been set up for it. */
const probesByHand: readonly (readonly [node: number, enabled: boolean, threshold: number, group: number])[] = [
  [1, true, 250, 1],
  [2, false, 250, 1],
  [3, true, 100, 2],
  [4, true, 250, 3],
  [5, true, 300, 4],
  [6, true, 250, 1],
  [7, true, 250, 1],
  [8, true, 250, 99],
  [51, true, 250, 1],
  [68, true, 250, 1],
  // of a node that is no longer there
  [9, true, 250, 1],
];

/** An earlier measurement of nodes 6 and 7, for targets that have changed since. Node 7 made it this very minute. */
const roundsByHand: readonly (readonly [node: number, measuredAt: number])[] = [
  [6, moment - 60],
  [7, moment],
];
const state = {
  raw: 'green',
  status: 'green',
  streak: 3,
  success: 10,
  attempts: 10,
  latency_ms: 50.5,
  targets: 1,
  interval_seconds: 60,
};

export const probeGroups = (targets: number): readonly Row<'tcp_probe_group'>[] =>
  [...groupsByHand, ...(targets > 0 ? [[manyTargets, 'many targets'] as const] : [])].map(([id, name, url = '']) => ({
    id: String(id),
    name,
    url,
    interval_minutes: '60',
    last_attempt: url === '' ? '0' : String(moment - 600),
    last_success: url === '' ? '0' : String(moment - 600),
    next_sync_at: url === '' ? '0' : String(moment + 3000),
    last_message: url === '' ? '尚未抓取' : '已同步 13 个目标',
    last_status: url === '' ? 'none' : 'ok',
    lock_token: null,
    lock_until: '0',
  }));

export const probeTargets = (targets: number): readonly Row<'tcp_probe_target'>[] =>
  [...targetsByHand, ...more(targets)].map(([group, carrier, label, ip, port], index) => ({
    id: String(index + 1),
    carrier,
    label,
    ip,
    port: String(port),
    source: group === 4 ? 'url' : 'manual',
    source_key: null,
    source_host_id: null,
    group_id: String(group),
  }));

export const probes = (): readonly Row<'tcp_probe'>[] =>
  [...probesByHand]
    .sort(([a], [b]) => a - b)
    .map(([node, enabled, threshold, group]) => ({
      node_id: String(node),
      enabled: enabled ? '1' : '0',
      threshold_ms: String(threshold),
      group_id: String(group),
    }));

export const probeRounds = (): readonly Row<'tcp_probe_round'>[] =>
  roundsByHand.map(([node, measuredAt], index) => ({
    id: String(index + 1),
    node_id: String(node),
    minute: String(Math.floor(measuredAt / 60)),
    measured_at: String(measuredAt),
    config_hash: String(node).repeat(64),
    results: '[]',
    states: JSON.stringify({ telecom: state, unicom: state, mobile: state }),
  }));

/** The service that finds targets by itself. It is switched off, as the old migrations leave it. */
export const probeSource = (): readonly Row<'tcp_probe_source'>[] => [
  {
    id: '1',
    enabled: '0',
    cities: '["北京","上海","广州"]',
    interval_hours: '6',
    last_attempt: '0',
    last_success: '0',
    next_sync_at: '0',
    last_message: '尚未同步',
    lock_token: null,
    lock_until: '0',
    last_status: 'none',
  },
];
