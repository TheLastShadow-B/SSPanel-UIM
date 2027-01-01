import { Settings } from '@panel/db';
import { fromPhpJson } from '@panel/legacy';
import { expect, test } from 'vitest';
import { withEntries } from './entry-groups.ts';
import { customer } from './testing.ts';

interface Case {
  readonly shared?: string;
  readonly groups?: string;
  readonly server?: string;
  readonly kind?: number;
  readonly settings?: string;
}
/** What a customer's app connects to. */
const serverFor = (id: number, picked: number, more: Case = {}): string | undefined => {
  const { shared = 'entry.example.com', groups = '["a","b","c"]', server = 'entry.example.com' } = more;
  const node = { name: 'n', kind: more.kind ?? 1, server, settings: fromPhpJson(more.settings ?? '{}') };
  const settings = new Settings(
    new Map([
      ['entry_shared_domain', shared],
      ['entry_group_domains', groups],
    ]),
  );
  const [found] = withEntries([node], customer({ id: BigInt(id), entry_group: picked }), settings);
  return found?.server;
};
const unchanged = 'entry.example.com';

test('a customer gets the group that was picked, or one by the number of the account', () => {
  expect([6, 7, 8].map((id) => serverFor(id, 0))).toEqual(['a', 'b', 'c']);
  expect([1, 2, 3].map((picked) => serverFor(7, picked))).toEqual(['a', 'b', 'c']);
  // a group that is gone counts as none
  expect(serverFor(7, 4)).toBe('b');
  // the order is the one in which they were written, not that of the numbers
  const groups = '{"12":" i ","2":"b","300":"x","0":"x","-1":"x","07":"x","1e2":"x","4":" ","5":7}';
  expect([6, 7, 8].map((id) => serverFor(id, 0, { groups }))).toEqual(['i', 'b', 'i']);
  expect(serverFor(6, 2, { groups })).toBe('b');
  expect(serverFor(6, 300, { groups })).toBe('i');
  // 255 is the last number that the column of a customer holds
  expect(serverFor(7, 1, { groups: '{"255":"last","256":"x"}' })).toBe('last');
  // the first one having the number 0 does not make it a list, which would count from 1
  expect(serverFor(7, 1, { groups: '{"0":"x","2":"b","1":"a"}' })).toBe('a');
});

test('without a shared address or groups nothing changes', () => {
  for (const more of [{ shared: '' }, { shared: ' \t' }, { groups: '' }, { groups: '[]' }, { groups: '{}' }]) {
    expect([more, serverFor(7, 1, more)]).toEqual([more, unchanged]);
  }
  for (const groups of ['no JSON', '7', '"a"', '[" "]', '{"x":"a"}']) {
    expect([groups, serverFor(7, 1, { groups })]).toEqual([groups, unchanged]);
  }
  expect(serverFor(7, 1, { shared: '', server: '' })).toBe('');
  expect(serverFor(7, 1, { server: 'other.example.com' })).toBe('other.example.com');
  expect(serverFor(7, 1, { server: 'ENTRY.example.COM', shared: ' entry.example.com ' })).toBe('a');
});

// The name of the server has to stand in the settings, or the app would ask for the name of the group.
test.each([
  [0, '{}', true],
  [0, '{"plugin":""}', true],
  [0, '{"plugin":"obfs"}', false],
  [1, '{"plugin":"obfs"}', true],
  [2, '{"host":"n"}', true],
  // left over from another kind: TUIC and Hysteria 2 have no other transport
  [2, '{"host":"n","network":"ws"}', true],
  [15, '{"host":"n","network":"ws"}', true],
  [2, '{"sni":"n"}', false],
  [15, '{"sni":"n"}', false],
  [15, '{"host":" "}', false],
  [15, '{"host":["n"]}', false],
  [15, '{"host":"n"}', true],
  [14, '{"host":"n"}', true],
  [14, '{"sni":"n"}', false],
  [14, '{"host":"n","network":""}', true],
  [14, '{"host":"n","network":"ws"}', false],
  [14, '{"host":"n","network":"ws","header":{"type":"none"}}', true],
  [11, '{}', true],
  [11, '{"network":""}', true],
  [11, '{"network":"ws"}', false],
  [11, '{"header":{"type":"http"}}', false],
  [11, '{"security":"xtls"}', true],
  [11, '{"security":"tls"}', false],
  [11, '{"security":"tls","host":"n"}', true],
  [11, '{"security":"tls","host":"n","sni":""}', false],
  [11, '{"security":"tls","host":"n","ws-opts":{"headers":{"Host":""}}}', false],
  [11, '{"security":"tls","host":"n","ws_opts":{"headers":{"Host":""}}}', false],
  [11, '{"security":"tls","host":"n","ws-opts":"text"}', true],
  [11, '{"security":"tls","host":"n","header":{"request":{"headers":{"Host":[""]}}}}', false],
  [12, '{"security":"xtls"}', false],
  [12, '{"security":"xtls","host":"n","sni":""}', true],
  [12, '{"security":"reality","host":"n"}', false],
  [12, '{"security":"reality","reality-opts":{"server_names":["n"]}}', true],
  // one byte of a text is a name as well
  [12, '{"security":"reality","reality-opts":{"server_names":"名"}}', true],
  [12, 'null', true],
  [3, '{"host":"n"}', false],
])('kind %i with %s: another address %s', (kind, settings, changes) => {
  expect(serverFor(7, 1, { kind, settings })).toBe(changes ? 'a' : unchanged);
});
