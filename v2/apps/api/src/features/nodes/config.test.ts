import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';
import { shownConfig } from './config.ts';

/**
 * Every setting whose value is shown, at its place, and who reads it there: the subscriptions, the program on the node,
 * or both. A name that is added to config.ts has to be added here too, with the same question: can it ever be a secret?
 */
const shown: readonly (readonly [place: string, readBy: 'subscriptions' | 'node' | 'both'])[] = [
  ['offset_port_user', 'subscriptions'],
  ['offset_port_node', 'both'],
  ['host', 'both'],
  ['sni', 'subscriptions'],
  ['servicename', 'both'],
  ['path', 'both'],
  ['network', 'both'],
  ['ws-opts/path', 'subscriptions'],
  ['ws-opts/headers/Host', 'subscriptions'],
  ['ws_opts/path', 'subscriptions'],
  ['ws_opts/headers/Host', 'subscriptions'],
  ['grpc-opts/grpc-service-name', 'subscriptions'],
  ['grpc-opts/serviceName', 'subscriptions'],
  ['grpc_opts/grpc-service-name', 'subscriptions'],
  ['grpc_opts/serviceName', 'subscriptions'],
  ['security', 'both'],
  ['tls', 'node'],
  ['method', 'both'],
  ['encryption', 'subscriptions'],
  ['flow', 'both'],
  ['fingerprint', 'subscriptions'],
  ['allow_insecure', 'both'],
  ['verify_cert', 'node'],
  ['enable_vless', 'node'],
  ['enable_xtls', 'node'],
  ['enable_reality', 'node'],
  ['reality-opts/dest', 'node'],
  ['reality-opts/proxy_protocol_ver', 'node'],
  ['reality-opts/server_names', 'both'],
  ['reality-opts/public_key', 'subscriptions'],
  ['reality-opts/min_client_ver', 'node'],
  ['reality-opts/max_client_ver', 'node'],
  ['reality-opts/max_time_diff', 'node'],
  ['reality-opts/short_ids', 'both'],
  ['udp', 'subscriptions'],
  ['uot', 'subscriptions'],
  ['congestion_control', 'subscriptions'],
  ['obfs', 'node'],
  ['plugin', 'subscriptions'],
  ['plugin_option/mode', 'subscriptions'],
  ['plugin_option/host', 'subscriptions'],
  ['plugin-opts/mode', 'subscriptions'],
  ['plugin-opts/host', 'subscriptions'],
  ['Hy2Opts/up_mbps', 'both'],
  ['Hy2Opts/down_mbps', 'both'],
  ['Hy2Opts/obfs', 'both'],
  ['Hy2Opts/obfs_min_packet_size', 'both'],
  ['Hy2Opts/obfs_max_packet_size', 'both'],
  ['Hy2Opts/hop_ports', 'subscriptions'],
  ['Hy2Opts/hop_interval', 'subscriptions'],
  ['Hy2Opts/masquerade/type', 'node'],
  ['Hy2Opts/masquerade/rewrite_host', 'node'],
  ['Hy2Opts/masquerade/insecure', 'node'],
  ['Hy2Opts/masquerade/dir', 'node'],
  ['Hy2Opts/masquerade/status_code', 'node'],
];

/** Settings that are read and not shown, because they are secret or free text. */
const hiddenOnPurpose = [
  'server_key',
  'header',
  'reality-opts/private_key',
  'Hy2Opts/obfs_password',
  'Hy2Opts/masquerade/url',
  'Hy2Opts/masquerade/content',
];
/** Groups that are handed on as a whole, so nobody knows what is in them. */
const unknownInside = ['h2-opts', 'h2_opts', 'http-opts', 'http_opts'];

const hidden = { hidden: true };

/** {"a": {"b": value}} for the place a/b. */
const at = (place: string, value: unknown): unknown =>
  place.split('/').reduceRight<unknown>((inner, name) => ({ [name]: inner }), value);
const configOf = (settings: unknown): unknown => shownConfig(JSON.stringify(settings)).config;

test.each(shown)('%s is shown as it is stored (%s)', (place) => {
  for (const value of ['443', 443, 1.5, true, false, null, '', ['', 'a', 0]]) {
    expect(configOf(at(place, value))).toEqual(at(place, value));
  }
  // what stands where a value should be is known to nobody
  expect(configOf(at(place, { any: 'secret' }))).toEqual(at(place, { any: hidden }));
});

test.each([...hiddenOnPurpose, 'password', 'token', 'Host', 'HOST', 'Path', 'reality-opts/host', 'ws-opts/Host'])(
  '%s is hidden, whatever it is',
  (place) => {
    for (const value of ['secret', 1]) {
      expect(configOf(at(place, value))).toEqual(at(place, hidden));
    }
  },
);

test('no other names are shown than those of this list', () => {
  const source = readFileSync(resolve(import.meta.dirname, 'config.ts'), 'utf8');
  const names = [...source.matchAll(/^ {2,}'?([\w-]+)'?: (?:true|'web address'|\{|webSocket|grpc|plugin),?/gm)];
  const listed = new Set(
    [...shown.map(([place]) => place), ...unknownInside, 'Hy2Opts/masquerade/url'].join('/').split('/'),
  );
  expect(names.length).toBeGreaterThan(40);
  expect(names.map(([, name]) => name).filter((name) => !listed.has(name ?? ''))).toEqual([]);
});

test('every setting that the subscriptions of the old panel read is either shown or hidden on purpose', () => {
  const folder = resolve(import.meta.dirname, '../../../../../../src/Services/Subscribe');
  const groups: Readonly<Record<string, string>> = {
    custom: '',
    node_custom_config: '',
    hy2_opts: 'Hy2Opts/',
    reality: 'reality-opts/',
    plugin_option: 'plugin_option/',
    ws_opts: 'ws_opts/',
    grpc_opts: 'grpc_opts/',
  };
  const read = new Set<string>();
  for (const file of readdirSync(folder)) {
    for (const [, group = '', names = ''] of readFileSync(resolve(folder, file), 'utf8').matchAll(
      /\$(custom|node_custom_config|hy2_opts|reality|plugin_option|ws_opts|grpc_opts)((?:\['[\w-]+'\])+)/g,
    )) {
      read.add((groups[group] ?? '') + [...names.matchAll(/'([\w-]+)'/g)].map(([, name]) => name).join('/'));
    }
  }
  const known = [...shown.map(([place]) => place), ...hiddenOnPurpose, ...unknownInside];
  const isKnown = (place: string): boolean =>
    known.some((one) => one === place || one.startsWith(`${place}/`) || place.startsWith(`${one}/`));
  expect(read.size).toBeGreaterThan(40);
  expect([...read].filter((place) => !isKnown(place))).toEqual([]);
  // and the other way round, so that nothing stands here with a wrong reason
  const readNames = new Set([...read].flatMap((place) => place.split('/')));
  for (const [place, by] of shown) {
    if (by !== 'node') expect([place, readNames.has(place.split('/').at(-1) ?? '')]).toEqual([place, true]);
  }
});

describe('of an address on the web', () => {
  const urlOf = (url: unknown): string => JSON.stringify(configOf(at('Hy2Opts/masquerade/url', url)));
  const answer = (url: object): string => JSON.stringify(at('Hy2Opts/masquerade/url', url));

  test.each([
    ['https://www.example.com', 'www.example.com'],
    ['http://www.example.com:8443/secret?secret#secret', 'www.example.com:8443'],
    ['https://WWW.Example.com:443?secret', 'WWW.Example.com:443'],
    ['https://a_b-c#secret', 'a_b-c'],
    ['https://192.0.2.10/secret', '192.0.2.10'],
    ['https://[2001:db8::A]:8443/secret', '[2001:db8::A]:8443'],
    // what comes after the host does not change it
    ['https://www.example.com/a b\\c@secret', 'www.example.com'],
  ])('only the host is shown, as it is stored: %j', (url, host) => {
    expect(urlOf(url)).toBe(answer({ hidden: true, host }));
  });

  test.each([
    // no two slashes, or more
    'https:secret',
    'https:/secret',
    'https:///secret',
    'https:\\\\secret',
    'https//secret',
    // somebody can stand before the host, and programs do not agree where that ends
    'https://user:secret@www.example.com/',
    'https://secret@www.example.com',
    'https://www.example.com\\@secret.example.net/',
    'https://www.example.com\\secret',
    // spaces and what nobody sees
    ' https://secret',
    'https://secret ',
    'https:// secret',
    'https://www.example.com secret',
    'https://www.example.com\t.secret/',
    'https://www.example.com\n',
    'https://www.example.com\0/',
    'https://www.example.com\u200b/',
    'https://www.example.com\u00a0/',
    // no host, or no port
    'https://',
    'https://?secret',
    'https://:8443/',
    'https://www.example.com:/',
    'https://www.example.com:secret/',
    'https://www.example.com:123456/',
    'https://[secret]/',
    'https://2001:db8::1/',
    // letters that only some programs take for those of a host
    'https://www%2eexample.com/',
    'https://www。example.com/',
    'https://www.example.com,secret/',
    // another kind of address, or none
    'secret',
    'www.example.com',
    'file:///secret',
    'secret://www.example.com',
    'secret https://www.example.com/',
    '//www.example.com/',
    '',
    5,
    true,
  ])('nothing is told when it is not plainly one: %j', (url) => {
    expect(urlOf(url)).toBe(answer({ hidden: true }));
  });
});

test('nothing at all about a name that nobody knows is told', () => {
  for (const value of [null, [], {}, ['secret'], [null, { a: 'secret' }], { type: 'secret' }]) {
    for (const name of ['unknown', 'server_key', 'header']) {
      expect(configOf({ [name]: value })).toEqual({ [name]: hidden });
    }
  }
});

test('a group that is empty stays one, and a list stays a list', () => {
  const text = '{"reality-opts":{},"ws-opts":[],"Hy2Opts":{"masquerade":{}},"h2-opts":{"host":["a"]},"plugin":[[]]}';
  expect(JSON.stringify(shownConfig(text).config)).toBe(text.replace('["a"]', '{"hidden":true}'));
});

test('one value in place of a group is hidden', () => {
  expect(configOf({ 'reality-opts': 'secret', Hy2Opts: 5, 'ws-opts': ['secret', null] })).toEqual({
    'reality-opts': hidden,
    Hy2Opts: hidden,
    'ws-opts': [hidden, null],
  });
});

test.each([
  ['', 'empty'],
  [' \n', 'empty'],
  ['{"host":"secret"', 'unreadable'],
  ['{"host":443.}', 'unreadable'],
  ['[{"host":"a"}]', 'list'],
  ['"secret"', 'single_value'],
  ['null', 'single_value'],
  ['5', 'single_value'],
])('settings that are %j are shown as nothing, with the reason', (text, config_problem) => {
  expect(shownConfig(text)).toEqual({ config: null, config_problem });
});

test('names that JavaScript has a use for are names like any other, and only __proto__ is left out, at any depth', () => {
  const { config } = shownConfig('{"constructor":"secret","toString":"secret","host":"a"}');
  expect(JSON.stringify(config)).toBe('{"constructor":{"hidden":true},"toString":{"hidden":true},"host":"a"}');
  const nested = shownConfig(
    '{"__proto__":{"host":"secret"},"ws-opts":{"__proto__":{"path":"secret"},"path":"/a","headers":{"__proto__":1}},' +
      '"plugin_option":[{"__proto__":["secret"],"mode":"tls"}]}',
  );
  expect(JSON.stringify(nested.config)).toBe('{"ws-opts":{"path":"/a","headers":{}},"plugin_option":[{"mode":"tls"}]}');
});

test('a number that JSON cannot hold is hidden, and a large one is the nearest', () => {
  expect(shownConfig('{"up":1,"offset_port_user":1e999,"offset_port_node":9007199254740993}').config).toEqual({
    up: hidden,
    offset_port_user: hidden,
    offset_port_node: 9_007_199_254_740_992,
  });
});
