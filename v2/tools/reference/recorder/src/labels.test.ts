import { makeDataset } from '@panel/dataset';
import { expect, test } from 'vitest';
import { ask, report } from './case.ts';
import { factsOf, falseShows, ruleFor, ruleNames } from './labels.ts';
import type { Recording } from './recording.ts';
import { required } from './required.ts';

const facts = factsOf(makeDataset(1, 'small'));
const recording = (
  shows: readonly string[],
  more: Partial<Extract<Recording, { request: unknown }>> = {},
): Recording => ({
  name: 'a/b',
  about: '',
  shows,
  clock: 0,
  zone: 'Asia/Shanghai',
  config: {},
  settings: {},
  client: '127.0.0.1',
  times: 1,
  request: ask('/func/ping'),
  answer: { status: 200, headers: [], body: Buffer.from('{"ret":1}') },
  changes: [],
  ...more,
});
const wrong = (...given: Parameters<typeof recording>): readonly string[] => falseShows(recording(...given), facts);
const row = { table: 'online_log', key: { id: '1' } };

test('a report that adds a row adds one, and one that updates does not', () => {
  const [added, changed] = [
    { ...row, after: { id: '1' } },
    { ...row, before: { id: '1' }, after: { id: '2' } },
  ];
  expect(wrong(['report-inserts'], { changes: [added] })).toEqual([]);
  expect(wrong(['report-inserts'], { changes: [changed] })).toEqual(['report-inserts']);
  expect(wrong(['report-updates'], { changes: [changed] })).toEqual([]);
  expect(wrong(['report-updates'], { changes: [changed, added] })).toEqual(['report-updates']);
  expect(wrong(['report-updates'])).toEqual(['report-updates']);
});

test('what was asked and what came back', () => {
  const answer = { status: 405, headers: [], body: Buffer.alloc(0) };
  const probe = { ...ask('/func/ping'), method: 'PROBE' };
  expect(wrong(['method-unknown'], { request: probe, answer })).toEqual([]);
  expect(wrong(['method-wrong'], { request: probe, answer })).toEqual(['method-wrong']);
  expect(wrong(['method-unknown'], { answer })).toEqual(['method-unknown']);
  expect(wrong(['method-unknown'], { request: probe })).toEqual(['method-unknown']);
  expect(wrong(['etag-same', 'route-ping', 'key-right', 'error-500'])).toEqual(['etag-same', 'error-500']);
  expect(wrong(['node-ip-free', 'node-ip-checked'], { config: { checkNodeIp: 'false' } })).toEqual(['node-ip-checked']);
  expect(wrong(['hour-8', 'hour-0', 'zone-utc'])).toEqual(['hour-0', 'zone-utc']);
});

test('the node and the customers that the data has', () => {
  const users = { request: ask('/users', 'node_id=51') };
  expect(wrong(['node-hidden', 'kind-14', 'kind-0', 'node-missing'], users)).toEqual(['kind-0', 'node-missing']);
  expect(wrong(['node-missing', 'node-hidden'], { request: ask('/nodes/999/info') })).toEqual(['node-hidden']);
  const twice = { request: report('/users/traffic', 'node_id=7', { data: [{ user_id: 999 }, { user_id: 999 }] }) };
  expect(wrong(['body-unknown-customer', 'body-same-customer-twice', 'body-500-entries'], twice)).toEqual([
    'body-500-entries',
  ]);
});

test('every rule belongs to a name, and the names without one are known', () => {
  expect(ruleNames.filter((name) => !Object.hasOwn(required, name))).toEqual([]);
  // What these show is a list of customers, a profile or a story as a whole, and a person has to read it.
  const byAPerson = `
    customer-ordinary customer-banned customer-expired customer-expires-now customer-out-of-traffic
    customer-exactly-at-traffic customer-over-ip-limit customer-at-ip-limit customer-administrator
    customer-speed-limit online-90-seconds online-ipv4 online-ipv6 address-kinds sub-host-right sub-address
    sub-address-in-profile sub-token-other-marks sub-token-spelling sub-token-cleaned sub-token-odd sub-path
    sub-limit-usual sub-limit-address sub-limit-token sub-limit-what-counts sub-limit-order sub-limit-opens
    sub-limit-zero sub-panel-name-quotes sub-panel-name-spaces sub-panel-name-chinese sub-panel-name-emoji
    sub-panel-name-signs sub-panel-name-mixed sub-panel-name-empty sub-panel-name-long sub-panel-page
    sub-customer-expired sub-customer-expires-now sub-customer-out-of-traffic sub-customer-at-traffic
    sub-expire-extremes sub-traffic-largest sub-log-agent sub-log-agent-empty sub-log-agent-long
    sub-log-agent-cleaned sub-notify sub-level-and-group sub-administrator sub-entry-customer
    sub-entry-settings`;
  expect(Object.keys(required).filter((name) => !ruleFor(name))).toEqual(byAPerson.trim().split(/\s+/));
});
