import { expect, test } from 'vitest';
import type { NodeRow } from './node.ts';
import { rateOf } from './node-rate.ts';

// the numbers are those of the old panel: recordings/mod_mu-write/dynamic-rate.txt

const settings = '{"max_rate":2.5,"max_rate_time":22,"min_rate":0.5,"min_rate_time":4}';
const node = (more: Partial<NodeRow>): NodeRow => ({
  id: '1',
  type: 1,
  sort: 11,
  server: '',
  custom_config: '{}',
  node_class: 0,
  node_group: 0,
  node_speedlimit: 0,
  node_bandwidth: 0n,
  node_bandwidth_limit: 0n,
  traffic_rate: '3.00',
  is_dynamic_rate: 1,
  dynamic_rate_type: 0,
  dynamic_rate_config: settings,
  ...more,
});
const halfPastNine = new Date('2026-03-01T09:30:00+08:00');

test('the rate of a node is the one that is written there, or the one of this hour where it changes', () => {
  expect(rateOf(node({ is_dynamic_rate: 0 }), halfPastNine, 'Asia/Shanghai')).toBe(3);
  expect(rateOf(node({}), halfPastNine, 'Asia/Shanghai')).toBe(0.61);
});

test.each([
  [0, [2.07, 0.5, 0.61, 1.16, 2.49, 2.36]],
  [1, [1.83, 0.5, 1.06, 1.39, 2.28, 2.17]],
])('a rate of the kind %i goes its own way through the day, by the clock of the zone', (kind, rates) => {
  for (const [zone, offset] of [
    ['Asia/Shanghai', '+08:00'],
    ['UTC', 'Z'],
  ] as const) {
    const found = ['00', '04', '09', '12', '20', '23'].map((hour) =>
      rateOf(node({ dynamic_rate_type: kind }), new Date(`2026-03-01T${hour}:00:00${offset}`), zone),
    );
    expect([zone, found]).toEqual([zone, rates]);
  }
});

test('a kind that nobody knows is a curve', () => {
  expect(rateOf(node({ dynamic_rate_type: 2 }), halfPastNine, 'Asia/Shanghai')).toBe(0.61);
});

test.each(['', '{}', '{"max_rate":', '5', '[1]', String.raw`{"\u0000":1,${settings.slice(1)}`])(
  'with the settings %j nothing is billed',
  (broken) => {
    expect(rateOf(node({ dynamic_rate_config: broken }), halfPastNine, 'Asia/Shanghai')).toBe(0);
  },
);
