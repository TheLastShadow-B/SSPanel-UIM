import { carrierNames, type Carrier, type NodeRow } from '../../src/admin/nodes/answers.ts';
import type { Connectivity, Rate, WholeNode } from '../../src/admin/nodes/one/answers.ts';
import { answer, answers, problem, wait } from '../shared/fake.ts';

/** What `?nodes=` in the address asks for. Without it there are two dozen nodes, with everything that can be wrong. */
const asked = new URLSearchParams(window.location.search).get('nodes');

/** And `?one=` about the node that is open, for what is asked about it alone. */
const askedOfOne = new URLSearchParams(window.location.search).get('one');

const gigabyte = 1024 ** 3;
const line = (latency: number): Carrier => ({ state: 'ok', latency_ms: latency });
const slow = (latency: number): Carrier => ({ state: 'slow', latency_ms: latency });
const down: Carrier = { state: 'down', latency_ms: null };
const unknown: Carrier = { state: 'unknown', latency_ms: null };
const notTested: Carrier = { state: 'not_tested', latency_ms: null };

/** As the API writes a moment: in the zone of the panel. */
const momentOf = (time: number): string => new Date(time + 8 * 3600_000).toISOString().replace(/\.\d+Z$/, '+08:00');
const secondsAgo = (seconds: number): string => momentOf(Date.now() - seconds * 1000);

const places = [
  ['香港', 'HK'],
  ['东京', 'JP'],
  ['台北', 'TW'],
  ['洛杉矶', 'US'],
  ['新加坡', 'SG'],
] as const;
const protocols: readonly NodeRow['protocol'][] = ['vless', 'hysteria2', 'shadowsocks_2022', 'trojan'];

function makeNode(index: number): NodeRow {
  const [place, country] = places[index % places.length] ?? places[0];
  const number = Math.floor(index / places.length) + 1;
  const used = ((index * 7919) % 900_000) / 1000;
  return {
    id: index + 1,
    name: `${place} ${String(number).padStart(2, '0')}`,
    address: `${country.toLowerCase()}-${number}.example.com`,
    country,
    protocol: protocols[index % protocols.length] ?? 'vless',
    visible: true,
    level: index % 3,
    group: index % 4,
    status: { state: 'online', last_check_in: secondsAgo(20 + (index % 40)), users_online: (index * 17) % 43 },
    traffic: {
      used_bytes: Math.round(used * gigabyte),
      limit_bytes: index % 3 === 0 ? null : (index % 2 === 0 ? 1000 : 2048) * gigabyte,
      reset_day: 1,
    },
    carriers: {
      telecom: line(34 + ((index * 7) % 170)),
      unicom: line(34 + ((index * 13) % 170)),
      mobile: line(34 + ((index * 29) % 170)),
    },
    problem: null,
  };
}

const silent = (state: 'late' | 'offline', seconds: number): Partial<NodeRow> => ({
  status: { state, last_check_in: secondsAgo(seconds), users_online: 0 },
  carriers: { telecom: unknown, unicom: unknown, mobile: unknown },
  problem: state,
});

/** What is different about some of them, by their number. */
const special: Readonly<Record<number, Partial<NodeRow>>> = {
  3: { carriers: { telecom: line(48), unicom: down, mobile: line(61) }, problem: 'carrier_down' },
  4: { name: '<b>洛杉矶</b> & "01"' },
  6: { name: '香港 01' },
  8: silent('offline', 47 * 60),
  9: {
    name: '洛杉矶 精品专线 02',
    traffic: { used_bytes: 1000 * gigabyte, limit_bytes: 1000 * gigabyte, reset_day: 1 },
    problem: 'out_of_traffic',
  },
  11: { carriers: { telecom: slow(412), unicom: line(70), mobile: slow(388) }, problem: 'carrier_slow' },
  12: { name: `东京 ${'很长的名字'.repeat(15)} 12` },
  14: silent('late', 4 * 60),
  15: {
    carriers: { telecom: unknown, unicom: unknown, mobile: unknown },
    problem: 'not_measured',
  },
  16: { carriers: { telecom: notTested, unicom: notTested, mobile: notTested } },
  17: { ...silent('offline', 70 * 60), problem: null, visible: false, country: null },
  18: { ...silent('offline', 0), status: { state: 'never', last_check_in: null, users_online: 0 }, problem: null },
  20: { traffic: { used_bytes: 1.4 * 1024 * gigabyte, limit_bytes: 5 * 1024 * gigabyte, reset_day: 1 } },
};

const count = asked === 'many' ? 500 : asked === 'none' ? 0 : 24;
/** The panel was away for eleven minutes: each that was online was heard of last before that. */
const stopped = (node: NodeRow, index: number): NodeRow =>
  asked === 'stopped' && node.visible && node.status.state === 'online'
    ? { ...node, ...silent('offline', 11 * 60 + 5 + (index % 40)) }
    : node;
const nodes = (): NodeRow[] =>
  Array.from({ length: count }, (_, index) => stopped({ ...makeNode(index), ...special[index + 1] }, index));

const list = (rows: readonly object[]): Response => answer(200, { data: rows, meta: { total: rows.length } });
const busy = (): Response => problem(503, 'unavailable', [], { 'retry-after': '5' });

const hours = { in_use: true, curve: 'linear', max: 2.5, max_hour: 22, min: 0.5, min_hour: 4 } as const;
/** What the traffic counts on some of them, by their number. On the others it counts once. */
const rates: Readonly<Record<number, Rate>> = {
  5: { mode: 'fixed', value: 1.33, now: 1.33, dynamic: null },
  7: { mode: 'dynamic', value: 3, now: 1.39, dynamic: hours },
  10: { mode: 'dynamic', value: 3, now: 1, dynamic: { ...hours, in_use: false, max_hour: 4, min_hour: 22 } },
};

const hidden = { hidden: true };
type Config = Pick<WholeNode, 'config' | 'config_problem'>;
const config = (settings: WholeNode['config']): Config => ({ config: settings, config_problem: null });
/** The settings of some of them, by their number. The others have none. */
const configs: Readonly<Record<number, Config>> = {
  2: config({
    offset_port_node: 443,
    host: 'www.example.com',
    Hy2Opts: {
      up_mbps: 100,
      down_mbps: 500,
      obfs: 'salamander',
      obfs_password: hidden,
      hop_ports: '20000-20100',
      masquerade: { type: 'proxy', url: { hidden: true, host: 'www.example.com' }, rewrite_host: true },
    },
  }),
  3: config({
    offset_port_user: '443',
    offset_port_node: '8443',
    network: 'tcp',
    security: 'reality',
    flow: 'xtls-rprx-vision',
    host: '',
    something_new: hidden,
    'reality-opts': {
      dest: 'www.example.com:443',
      server_names: ['www.example.com', 'example.com'],
      private_key: hidden,
      short_ids: ['', '0123abcd'],
      min_client_ver: null,
    },
  }),
  5: { config: null, config_problem: 'unreadable' },
  // what is long, has markup, or is a list where nobody expects one
  12: config({
    offset_port_user: 443,
    host: '<b onclick="alert(1)">www.example.com</b> &amp; <i>"cdn"</i>',
    path: `/live/${'0123456789abcdef'.repeat(16)}?ed=2048`,
    a_name_that_nobody_knows_and_that_is_much_longer_than_a_phone_has_room_for_in_one_line: hidden,
    'ws-opts': [{ path: '/a', headers: { Host: 'www.example.com', Authorization: hidden } }, hidden],
    'reality-opts': {
      server_names: ['a-name-that-is-so-long-that-it-needs-a-line-of-its-own.cdn.example.com', 'example.com'],
    },
  }),
};

const wholeOf = (node: NodeRow): WholeNode => ({
  ...node,
  country_source: node.country === null ? null : node.id % 2 === 0 ? 'set' : 'recognised',
  protocol_number: 12,
  speed_limit_mbps: node.id % 2 === 0 ? 200 : null,
  rate: rates[node.id] ?? { mode: 'fixed', value: 1, now: 1, dynamic: null },
  ...(configs[node.id] ?? { config: null, config_problem: 'empty' }),
  resolved: { ipv4: '192.0.2.10', ipv6: node.id % 2 === 0 ? '2001:db8:1234:5678:9abc:def0:1234:5678' : null },
});

type Trouble = Connectivity['troubles'][number];
const minutes = (count: number): string => secondsAgo(count * 60);
const trouble = (
  carrier: Trouble['carrier'],
  state: Trouble['state'],
  from: number,
  to: number | null,
  isEndKnown = to !== null,
): Trouble => ({
  ...{ carrier, state, from: minutes(from), is_end_known: isEndKnown },
  to: to === null ? null : minutes(to),
});
/** What the last 24 hours of some of them were like. */
const troubles: Readonly<Record<number, readonly Trouble[]>> = {
  3: [trouble('unicom', 'down', 90, null), trouble('mobile', 'slow', 11 * 60, 11 * 60 - 15)],
  // the other line was still down when the node fell silent
  8: [trouble('mobile', 'down', 60, 47, false), trouble('unicom', 'down', 140, 50)],
  // one that comes and goes, and one that was there before the day began
  11: [
    trouble('mobile', 'slow', 7, null),
    ...Array.from({ length: 12 }, (_, index) => trouble('telecom', 'down', 60 * index + 75, 60 * index + 60)),
    trouble('telecom', 'slow', 24 * 60 - 15, null),
  ],
  17: [trouble('telecom', 'slow', 5 * 60, 4 * 60)],
};

/** The times in which one of them measured nothing, in minutes before now. */
const gaps: Readonly<Record<number, readonly (readonly [from: number, to: number])[]>> = {
  4: [
    [20 * 60, 18 * 60 + 15],
    [300, 270],
  ],
  8: [[47, 0]],
  // its first hour
  13: [[25 * 60, 60]],
  15: [[12, 0]],
  // hidden since then
  17: [[70, 0]],
};
type Day = Connectivity['carriers']['telecom'];
type Target = Day['targets'][number];
/** What is measured for each carrier. */
const targets: Readonly<Record<keyof NodeRow['carriers'], readonly string[]>> = {
  telecom: ['北京电信', '上海电信 "2"'],
  unicom: ['广州联通'],
  mobile: ['广州移动'],
};
/** Whoever writes the targets can write this. */
const oddTargets: typeof targets = {
  telecom: [
    '<img src=x onerror=alert(1)>',
    '江苏省南京市电信骨干网第二测量点（每十五分钟更换一次地址）'.repeat(3).slice(0, 80),
  ],
  unicom: ['n'.repeat(80)],
  mobile: [''],
};
const quarter = 15 * 60_000;

const connectivityOf = (node: NodeRow): Connectivity => {
  const isMeasured = carrierNames.some((name) => node.carriers[name].state !== 'not_tested');
  // with the quarter of an hour that is not over there are 96
  const begin = (Math.floor(Date.now() / quarter) - 95) * quarter;
  const hasGap = (from: number, until: number): boolean =>
    (gaps[node.id] ?? []).some(([first, last]) => {
      const [start, end] = [Date.now() - first * 60_000, Date.now() - last * 60_000];
      return Math.min(until, end) - Math.max(from, start) > quarter / 5;
    });
  const day = (name: keyof NodeRow['carriers']): Day => {
    const cells = Array.from({ length: 96 }, (_, index): Day['cells'][number] => {
      const [from, until] = [begin + index * quarter, begin + (index + 1) * quarter];
      const wrong = (troubles[node.id] ?? [])
        .filter(({ carrier }) => carrier === name)
        .filter((one) => Date.parse(one.from) < until && (one.to === null || Date.parse(one.to) > from))
        .map(({ state }) => state);
      const good = isMeasured && !hasGap(from, until) ? 'ok' : 'unknown';
      const state = wrong.includes('down') ? 'down' : (wrong[0] ?? good);
      return { state, successes: 150, attempts: 150, coverage_percent: state === 'unknown' ? 0 : 100 };
    });
    const known = cells.filter(({ state }) => state !== 'unknown');
    const up = known.filter(({ state }) => state !== 'down');
    const history = {
      availability_percent: known.length === 0 ? null : Math.round((up.length / known.length) * 10_000) / 100,
      coverage_percent: Math.round((known.length / cells.length) * 1000) / 10,
      cells,
    };
    const { state, latency_ms } = node.carriers[name];
    const measured = (node.id === 4 ? oddTargets : targets)[name].map((label, index): Target => ({
      ...{ id: index + 1 + carrierNames.indexOf(name) * 10, label, address: `192.0.2.${101 + index}`, port: 443 },
      ...{ state: state === 'not_tested' ? 'unknown' : state, latency_ms, successes: 10, attempts: 10 },
      ...history,
      // one that came later
      ...(node.id === 13 && index === 1 && { coverage_percent: 1.7 }),
    }));
    return { ...node.carriers[name], ...history, targets: measured };
  };
  return {
    enabled: isMeasured,
    threshold_ms: 250,
    interval_seconds: 60,
    // the last gap of some of them is not over
    last_measured: isMeasured ? minutes(gaps[node.id]?.find(([, until]) => until === 0)?.[0] ?? 0) : null,
    from: momentOf(begin),
    to: minutes(0),
    cell_minutes: 15,
    carriers: { telecom: day('telecom'), unicom: day('unicom'), mobile: day('mobile') },
    troubles: [...(troubles[node.id] ?? [])],
  };
};

/** One of the two questions about an open node. */
const ofOne = (answerWith: () => Response) => async (): Promise<Response> => {
  await wait(100);
  if (askedOfOne === 'loading') await wait(60_000);
  if (askedOfOne === 'failed') return problem(500, 'internal_error');
  return askedOfOne === 'busy' ? busy() : answerWith();
};

/** Makes the made-up server answer for the nodes too. */
export function addNodes(): void {
  answers.set('/admin/nodes', async () => {
    await wait(100);
    if (asked === 'failed') return problem(500, 'internal_error');
    if (asked === 'loading') await wait(60_000);
    return asked === 'busy' ? busy() : list(nodes());
  });

  // the page asks for this from its second question on
  answers.set('/admin/nodes/status', () => {
    if (asked === 'away') throw new TypeError('failed to fetch');
    if (asked === 'signed-out') return problem(401, 'not_signed_in');
    const now = nodes();
    return list(
      // they have all just stopped at once
      asked === 'waiting'
        ? now.map((node) =>
            node.visible && node.status.state === 'online' ? { ...node, ...silent('late', 175) } : node,
          )
        : now,
    );
  });

  for (const node of nodes()) {
    const path = `/admin/nodes/${node.id}`;
    answers.set(
      path,
      ofOne(() => answer(200, { data: wholeOf(node) })),
    );
    answers.set(
      `${path}/connectivity`,
      ofOne(() => answer(200, { data: connectivityOf(node) })),
    );
  }
}
