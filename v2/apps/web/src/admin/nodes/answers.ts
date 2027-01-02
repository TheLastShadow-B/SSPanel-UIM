import type { nodeRow, nodeStatus } from '@panel/contract';
import {
  isNumber,
  isObject,
  isOneOf,
  isText,
  isWhole,
  isYesOrNo,
  orNull,
  readList,
  type Read,
} from '../../api/read.ts';

/** What changes all the time about a node. */
export type NodeStatus = ReturnType<(typeof nodeStatus)['parse']>;
type WholeRow = ReturnType<(typeof nodeRow)['parse']>;
/** What the list shows of a node, and what it is found by. */
export type NodeRow = NodeStatus &
  Pick<WholeRow, 'name' | 'address' | 'country' | 'protocol' | 'level' | 'group' | 'traffic'>;

export type NodeState = NodeStatus['status']['state'];
export type NodeProblem = NonNullable<NodeStatus['problem']>;
export type Protocol = NodeRow['protocol'];
export type CarrierName = keyof NodeStatus['carriers'];
export type Carrier = NodeStatus['carriers'][CarrierName];

export const carrierNames: readonly CarrierName[] = ['telecom', 'unicom', 'mobile'];

const isCarrier = isObject<Carrier>({
  state: isOneOf<Carrier['state']>(['ok', 'slow', 'down', 'unknown', 'not_tested']),
  latency_ms: orNull(isNumber),
});

/** What every answer about a node has. */
export const statusFields = {
  id: isWhole,
  visible: isYesOrNo,
  status: isObject<NodeStatus['status']>({
    state: isOneOf<NodeState>(['never', 'online', 'late', 'offline']),
    last_check_in: orNull(isText),
    users_online: isWhole,
  }),
  carriers: isObject<NodeStatus['carriers']>({ telecom: isCarrier, unicom: isCarrier, mobile: isCarrier }),
  problem: orNull(
    isOneOf<NodeProblem>(['offline', 'late', 'out_of_traffic', 'carrier_down', 'carrier_slow', 'not_measured']),
  ),
};

/** The answer of `GET /admin/nodes/status`. */
export const readStatus: Read<readonly NodeStatus[]> = readList(
  isObject<NodeStatus>({ ...statusFields, traffic: isObject<NodeStatus['traffic']>({ used_bytes: isNumber }) }),
);

/** What every answer about one or all of them has besides. */
export const rowFields = {
  ...statusFields,
  name: isText,
  address: isText,
  country: orNull(isText),
  protocol: isOneOf<Protocol>([
    'shadowsocks',
    'shadowsocks_2022',
    'tuic',
    'wireguard',
    'vmess',
    'vless',
    'trojan',
    'hysteria2',
    'unknown',
  ]),
  level: isWhole,
  group: isWhole,
  traffic: isObject<NodeRow['traffic']>({
    used_bytes: isNumber,
    limit_bytes: orNull(isNumber),
    reset_day: orNull(isWhole),
  }),
};

/** The answer of `GET /admin/nodes`. */
export const readRows: Read<readonly NodeRow[]> = readList(isObject<NodeRow>(rowFields));
