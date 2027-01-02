import type { node, nodeConnectivity } from '@panel/contract';
import {
  isListOf,
  isNumber,
  isObject,
  isOneOf,
  isRecord,
  isText,
  isWhole,
  isYesOrNo,
  orNull,
  readData,
  type Read,
} from '../../../api/read.ts';
import { carrierNames, rowFields, type CarrierName } from '../answers.ts';

/** Everything about one node, its settings among it. */
export type WholeNode = ReturnType<(typeof node)['parse']>;
export type Rate = WholeNode['rate'];

/** How a node reached the carriers in the last 24 hours. */
export type Connectivity = ReturnType<(typeof nodeConnectivity)['parse']>['data'];
type CarrierDay = Connectivity['carriers'][CarrierName];
type Target = CarrierDay['targets'][number];
type Cell = CarrierDay['cells'][number];

/** The answer of `GET /admin/nodes/{id}`. */
export const readWhole: Read<WholeNode> = readData(
  isObject<WholeNode>({
    ...rowFields,
    country_source: orNull(isOneOf<'set' | 'recognised'>(['set', 'recognised'])),
    protocol_number: isWhole,
    speed_limit_mbps: orNull(isWhole),
    rate: isObject<Rate>({
      mode: isOneOf<Rate['mode']>(['fixed', 'dynamic']),
      value: isNumber,
      now: isNumber,
      dynamic: orNull(
        isObject<NonNullable<Rate['dynamic']>>({
          in_use: isYesOrNo,
          curve: isOneOf<'logistic' | 'linear'>(['logistic', 'linear']),
          max: isNumber,
          max_hour: isWhole,
          min: isNumber,
          min_hour: isWhole,
        }),
      ),
    }),
    config: orNull(isRecord),
    config_problem: orNull(
      isOneOf<NonNullable<WholeNode['config_problem']>>(['empty', 'unreadable', 'list', 'single_value']),
    ),
    resolved: isObject<WholeNode['resolved']>({ ipv4: orNull(isText), ipv6: orNull(isText) }),
  }),
);

const isLineState = isOneOf<Cell['state']>(['ok', 'slow', 'down', 'unknown']);

const history = {
  availability_percent: orNull(isNumber),
  coverage_percent: isNumber,
  cells: isListOf(
    isObject<Cell>({ state: isLineState, successes: isWhole, attempts: isWhole, coverage_percent: isNumber }),
  ),
};

const isCarrierDay = isObject<CarrierDay>({
  state: isOneOf<CarrierDay['state']>(['ok', 'slow', 'down', 'unknown', 'not_tested']),
  latency_ms: orNull(isNumber),
  ...history,
  targets: isListOf(
    isObject<Target>({
      id: isWhole,
      label: isText,
      address: isText,
      port: isWhole,
      state: isLineState,
      latency_ms: orNull(isNumber),
      successes: isWhole,
      attempts: isWhole,
      ...history,
    }),
  ),
});

/** The answer of `GET /admin/nodes/{id}/connectivity`. */
export const readConnectivity: Read<Connectivity> = readData(
  isObject<Connectivity>({
    enabled: isYesOrNo,
    threshold_ms: isWhole,
    interval_seconds: isWhole,
    last_measured: orNull(isText),
    from: isText,
    to: isText,
    cell_minutes: (value): value is 15 => value === 15,
    carriers: isObject<Connectivity['carriers']>({
      telecom: isCarrierDay,
      unicom: isCarrierDay,
      mobile: isCarrierDay,
    }),
    troubles: isListOf(
      isObject<Connectivity['troubles'][number]>({
        carrier: isOneOf<CarrierName>(carrierNames),
        state: isOneOf<'slow' | 'down'>(['slow', 'down']),
        from: isText,
        to: orNull(isText),
        is_end_known: isYesOrNo,
      }),
    ),
  }),
);
