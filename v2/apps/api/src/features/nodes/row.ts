import type { node, nodeRow, nodeStatus } from '@panel/contract';
import { nodeProblem, nodeState, regionOf } from '@panel/core';
import type { Lines } from '@panel/program';
import { z } from 'zod';
import { shownConfig } from './config.ts';
import { protocolOf } from './protocols.ts';
import { describeRate } from './rate.ts';
import { timeIn } from './time.ts';

const whole = z.int().min(0);
const int64 = z
  .string()
  .regex(/^[0-9]{1,20}$/)
  .transform((digits) => BigInt(digits));

// The columns that are read of a node: these and no others. `password` must never be among them.
export const statusRow = z.object({
  id: z.string().transform(Number).pipe(z.int()),
  type: whole,
  node_heartbeat: whole,
  node_bandwidth: int64,
  node_bandwidth_limit: int64,
});
export const listedRow = statusRow.extend({
  name: z.string(),
  server: z.string(),
  country: z.string(),
  sort: whole,
  node_class: whole,
  node_group: whole,
  node_speedlimit: whole,
  bandwidthlimit_resetday: whole,
  traffic_rate: z.string().regex(/^[0-9]+(\.[0-9]+)?$/),
  is_dynamic_rate: whole,
  dynamic_rate_type: whole,
  dynamic_rate_config: z.string(),
});
export const wholeRow = listedRow.extend({ custom_config: z.string(), ipv4: z.string(), ipv6: z.string() });

/** What stands in other tables about the nodes, and when and where it is now. */
export interface Around {
  readonly now: Date;
  readonly zone: string;
  /** A node without customers is not in it. */
  readonly online: ReadonlyMap<number, number>;
  readonly lines: (node: number) => Lines;
}

const inSeconds = (at: Date): number => Math.floor(at.getTime() / 1000);
/** 0 stands for "none" in most columns. */
const orNone = (value: number): number | null => (value === 0 ? null : value);

export function describeStatus(row: z.output<typeof statusRow>, around: Around): z.input<typeof nodeStatus> {
  const state = nodeState(row.node_heartbeat, inSeconds(around.now));
  const { carriers, isUnmeasured } = around.lines(row.id);
  const visible = row.type !== 0;
  const problem = nodeProblem({
    visible,
    state,
    usedBytes: row.node_bandwidth,
    limitBytes: row.node_bandwidth_limit,
    carriers: Object.values(carriers).map((line) => line.state),
    isUnmeasured,
  });
  return {
    id: row.id,
    visible,
    status: {
      state,
      last_check_in: state === 'never' ? null : timeIn(around.zone, row.node_heartbeat),
      users_online: around.online.get(row.id) ?? 0,
    },
    traffic: { used_bytes: Number(row.node_bandwidth) },
    carriers,
    problem: problem ?? null,
  };
}

/** What the operator set counts. Anything that is no code of two letters is as good as nothing. */
function countryOf({ country, name }: z.output<typeof listedRow>) {
  const set = country.trim();
  // looked at before they are capitals, because ß would become SS
  if (/^[A-Za-z]{2}$/.test(set)) return { country: set.toUpperCase(), country_source: 'set' } as const;
  const recognised = regionOf(name);
  return recognised === undefined
    ? ({ country: null, country_source: null } as const)
    : ({ country: recognised, country_source: 'recognised' } as const);
}

export function describeRow(row: z.output<typeof listedRow>, around: Around): z.input<typeof nodeRow> {
  const status = describeStatus(row, around);
  return {
    ...status,
    name: row.name,
    address: row.server,
    ...countryOf(row),
    protocol: protocolOf(row.sort),
    protocol_number: row.sort,
    level: row.node_class,
    group: row.node_group,
    speed_limit_mbps: orNone(row.node_speedlimit),
    rate: describeRate(row, around.now, around.zone),
    traffic: {
      ...status.traffic,
      limit_bytes: orNone(Number(row.node_bandwidth_limit)),
      reset_day: orNone(row.bandwidthlimit_resetday),
    },
  };
}

export const describeNode = (row: z.output<typeof wholeRow>, around: Around): z.input<typeof node> => ({
  ...describeRow(row, around),
  ...shownConfig(row.custom_config),
  // the columns cannot be empty, so the address of the machine itself stands for none
  resolved: { ipv4: row.ipv4 === '127.0.0.1' ? null : row.ipv4, ipv6: row.ipv6 === '::1' ? null : row.ipv6 },
});
