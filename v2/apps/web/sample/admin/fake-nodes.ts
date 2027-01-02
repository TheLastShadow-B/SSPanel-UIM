import type { Carrier, NodeRow } from '../../src/admin/nodes/answers.ts';
import { answer, answers, problem, wait } from '../shared/fake.ts';

/** What `?nodes=` in the address asks for. Without it there are two dozen nodes, with everything that can be wrong. */
const asked = new URLSearchParams(window.location.search).get('nodes');

const gigabyte = 1024 ** 3;
const line = (latency: number): Carrier => ({ state: 'ok', latency_ms: latency });
const slow = (latency: number): Carrier => ({ state: 'slow', latency_ms: latency });
const down: Carrier = { state: 'down', latency_ms: null };
const unknown: Carrier = { state: 'unknown', latency_ms: null };
const notTested: Carrier = { state: 'not_tested', latency_ms: null };

/** As the API writes a moment: in the zone of the panel. */
const secondsAgo = (seconds: number): string =>
  new Date(Date.now() - seconds * 1000 + 8 * 3600_000).toISOString().replace(/\.\d+Z$/, '+08:00');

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
  17: { ...silent('offline', 3 * 86_400), problem: null, visible: false, country: null },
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
}
