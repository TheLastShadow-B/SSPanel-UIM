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
  Pick<WholeRow, 'name' | 'address' | 'country' | 'protocol' | 'visible' | 'level' | 'group' | 'traffic'>;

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

const parts = {
  id: isWhole,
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
  isObject<NodeStatus>({ ...parts, traffic: isObject<NodeStatus['traffic']>({ used_bytes: isNumber }) }),
);

/** The answer of `GET /admin/nodes`. */
export const readRows: Read<readonly NodeRow[]> = readList(
  isObject<NodeRow>({
    ...parts,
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
    visible: isYesOrNo,
    level: isWhole,
    group: isWhole,
    traffic: isObject<NodeRow['traffic']>({
      used_bytes: isNumber,
      limit_bytes: orNull(isNumber),
      reset_day: orNull(isWhole),
    }),
  }),
);
