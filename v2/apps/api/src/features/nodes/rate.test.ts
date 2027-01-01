import { expect, test } from 'vitest';
import { rateOf } from '../node-api/node-rate.ts';
import { describeRate } from './rate.ts';

const fixed = { traffic_rate: '1.00', is_dynamic_rate: 0, dynamic_rate_type: 0, dynamic_rate_config: '{}' };
const noon = new Date('2026-03-01T04:00:00Z');
const zone = 'Asia/Shanghai';

test('a number of JSON holds every rate that the column can hold, exactly', () => {
  // decimal(5,2), so from 0.00 to 999.99
  for (let hundredths = 0; hundredths < 100_000; hundredths++) {
    const stored = `${Math.floor(hundredths / 100)}.${String(hundredths % 100).padStart(2, '0')}`;
    const sent = JSON.stringify(describeRate({ ...fixed, traffic_rate: stored }, noon, zone).value);
    const [whole = '', digits = ''] = sent.split('.');
    if (`${whole}.${digits.padEnd(2, '0')}` !== stored) expect(sent).toBe(stored);
  }
});

test('what counts now is what the traffic is billed with', () => {
  const rates = { max_rate: 2.5, max_rate_time: 22, min_rate: 0.5, min_rate_time: 4 };
  const settings = [
    ...[rates, { ...rates, max_rate: '3.2' }, { ...rates, max_rate: 1000 }, { max_rate: 2 }, {}].map((one) =>
      JSON.stringify(one),
    ),
    ...['', '[1]', '5', '{"max_rate":', '{"max_rate":1e999}', 'null'],
  ];
  for (const dynamic_rate_config of settings) {
    for (const dynamic_rate_type of [0, 1, 2]) {
      for (let hour = 0; hour < 24; hour++) {
        const now = new Date(noon.getTime() + hour * 3_600_000);
        const node = { ...fixed, is_dynamic_rate: 1, dynamic_rate_type, dynamic_rate_config };
        const row = {
          ...node,
          id: '1',
          type: 1,
          sort: 14,
          node_class: 0,
          node_group: 0,
          node_speedlimit: 0,
          node_bandwidth: 0n,
          node_bandwidth_limit: 0n,
          server: '',
          custom_config: '{}',
        };
        expect([dynamic_rate_config, hour, describeRate(node, now, zone).now]).toEqual([
          dynamic_rate_config,
          hour,
          rateOf(row, now, zone),
        ]);
      }
    }
  }
});

test('a rate that moves says how, and one without settings says that there are none', () => {
  const dynamic_rate_config = '{"max_rate":2.5,"max_rate_time":22,"min_rate":"0.5","min_rate_time":4}';
  expect(describeRate({ ...fixed, is_dynamic_rate: 1, dynamic_rate_type: 1, dynamic_rate_config }, noon, zone)).toEqual(
    {
      mode: 'dynamic',
      value: 1,
      now: 1.39,
      dynamic: { in_use: true, curve: 'linear', max: 2.5, max_hour: 22, min: 0.5, min_hour: 4 },
    },
  );
  for (const nothing of ['{}', '', '5', '{"max_rate":1e999}']) {
    expect(describeRate({ ...fixed, dynamic_rate_config: nothing }, noon, zone).dynamic).toBeNull();
  }
});

test('whether traffic is billed by the settings of a rate', () => {
  const usable = { max_rate: 2.5, max_rate_time: 22, min_rate: 0.5, min_rate_time: 4 };
  const isInUse = (is_dynamic_rate: number, settings: object): boolean | undefined =>
    describeRate({ ...fixed, is_dynamic_rate, dynamic_rate_config: JSON.stringify(settings) }, noon, zone).dynamic
      ?.in_use;
  expect(isInUse(1, usable)).toBe(true);
  expect(isInUse(0, usable)).toBe(false);
  for (const wrong of [{ min_rate_time: 23 }, { max_rate_time: 25 }, { max_rate: 1000 }, { min_rate: -1 }]) {
    expect([wrong, isInUse(1, { ...usable, ...wrong })]).toEqual([wrong, false]);
  }
});
