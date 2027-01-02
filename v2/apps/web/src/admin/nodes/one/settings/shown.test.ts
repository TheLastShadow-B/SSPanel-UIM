import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { zh } from '../../../wording/zh.ts';
import { settingsOf, type Setting, type Shown } from './shown.ts';

const words = zh.nodes.settings;
const hidden = { hidden: true };

const text = (shown: Shown): string => {
  switch (shown.is) {
    case 'text':
      return `"${shown.text}"`;
    case 'word':
      return shown.word;
    case 'hidden':
      return shown.host === null ? 'hidden' : `hidden, but ${shown.host}`;
    case 'list':
      return `[${shown.items.map(text).join(', ')}]`;
    case 'group':
      return `{${lines(shown.settings).join('; ')}}`;
  }
};
const lines = (settings: readonly Setting[]): string[] => settings.map(({ name, shown }) => `${name}: ${text(shown)}`);
/** What an answer with these settings shows, line by line. */
function show(config: Record<string, unknown>): string[] {
  const found = settingsOf({ config, config_problem: null }, words);
  return 'settings' in found ? lines(found.settings) : [found.problem];
}

describe('the settings of a node', () => {
  it('have names that can be read, and one that nobody knows is shown as it is written', () => {
    expect(show({ 'reality-opts': { public_key: 'k', short_id: hidden }, somethingNew: hidden })).toEqual([
      'somethingNew: hidden',
      'REALITY: {公钥: "k"; short_id: hidden}',
    ]);
    // a name counts only at its place, and never because every object has it
    const unknown = ['public_key', 'reality-opts/dest', 'constructor'];
    expect(show(Object.fromEntries(unknown.map((name) => [name, hidden])))).toEqual(
      unknown.map((name) => `${name}: hidden`),
    );
    expect(show({ path: { host: hidden }, unknown: { host: hidden } })).toEqual([
      '路径: {host: hidden}',
      'unknown: {host: hidden}',
    ]);
    expect(show({ '': hidden, ' \u200b': hidden })).toEqual(['没有名称: hidden', '没有名称: hidden']);
  });

  it('have the same order on every node, with those last that hold others', () => {
    const wanted = ['客户连接端口: "443"', '域名: "a"', 'z: hidden', 'b: hidden', 'WebSocket: {路径: "/"}'];
    expect(show({ 'ws-opts': { path: '/' }, z: hidden, host: 'a', b: hidden, offset_port_user: '443' })).toEqual(
      wanted,
    );
    expect(show({ z: hidden, offset_port_user: 443, b: hidden, 'ws-opts': { path: '/' }, host: 'a' })).toEqual(wanted);
    // one that holds nothing that can be seen is a value like any other
    expect(show({ 'reality-opts': hidden, host: 'a', 'ws-opts': {} })).toEqual([
      '域名: "a"',
      'WebSocket: 空',
      'REALITY: hidden',
    ]);
  });

  it('that are hidden look like nothing else', () => {
    expect(show({ host: '', sni: null, path: '  \n', network: '\u200b\u202e', method: [], flow: {} })).toEqual([
      '域名: 空',
      'SNI: 未设置',
      '传输方式: 只有看不见的字符',
      '路径: 只有看不见的字符',
      '流控: 空',
      '加密方式: 空',
    ]);
    expect(show({ server_key: hidden, host: '已隐藏' })).toEqual(['域名: "已隐藏"', '服务端密钥: hidden']);
    // of an address on the web the host is known
    const url = { hidden: true, host: 'www.example.com:8443' };
    expect(show({ Hy2Opts: { masquerade: { url } } })).toEqual([
      'Hysteria2: {伪装网站: {网址: hidden, but www.example.com:8443}}',
    ]);
    // a setting can be called like the mark itself
    expect(show({ 'ws-opts': { hidden, path: '/' } })).toEqual(['WebSocket: {路径: "/"; hidden: hidden}']);
  });

  it('are shown as they are stored', () => {
    expect(
      show({ host: ' <b>a</b>\n ', offset_port_user: 443, offset_port_node: '0443', udp: true, tls: false, uot: 0 }),
    ).toEqual([
      '客户连接端口: "443"',
      '节点监听端口: "0443"',
      '域名: " <b>a</b>\n "',
      '启用 TLS: "否"',
      '支持 UDP: "是"',
      '用 TCP 传输 UDP: "0"',
    ]);
    expect(show({ Hy2Opts: { up_mbps: 100.5, down_mbps: 1e22 } })).toEqual([
      'Hysteria2: {上行带宽（Mbps）: "100.5"; 下行带宽（Mbps）: "1e+22"}',
    ]);
  });

  it('can be lists, and the items of one that holds others have numbers', () => {
    expect(show({ 'reality-opts': { short_ids: ['', '0123abcd', null] } })).toEqual([
      'REALITY: {短 ID: [空, "0123abcd", 未设置]}',
    ]);
    expect(show({ 'ws-opts': [{ path: '/a', key: hidden }, hidden, []] })).toEqual([
      'WebSocket: {第 1 项: {路径: "/a"; key: hidden}; 第 2 项: hidden; 第 3 项: 空}',
    ]);
    expect(show({ path: [['a', 'b'], 'c'] })).toEqual(['路径: {第 1 项: ["a", "b"]; 第 2 项: "c"}']);
  });

  it('that cannot be read say so, and so do those that are empty', () => {
    for (const problem of ['empty', 'unreadable', 'list', 'single_value'] as const) {
      expect(settingsOf({ config: null, config_problem: problem }, words)).toEqual({ problem });
    }
    expect(show({})).toEqual(['empty']);
    expect(new Set(Object.values(words.problems)).size).toBe(4);
  });
});

/** Every place in the wording, as the names that lead to it: "Hy2Opts/masquerade/url". */
interface Group {
  readonly name: string;
  readonly inside: Names;
}
type Names = Readonly<Record<string, string | Group>>;
const placesIn = (names: Names, above = ''): string[] =>
  Object.entries(names).flatMap(([name, one]) =>
    typeof one === 'string' ? [above + name] : [above + name, ...placesIn(one.inside, `${above}${name}/`)],
  );

describe('the names of the settings', () => {
  it('are there for each that the panel or a node reads, and for no other', () => {
    // the check of the API lists them by who reads them
    const file = resolve(import.meta.dirname, '../../../../../../../packages/cli/src/checks/nodes-api/harmless.ts');
    const source = readFileSync(file, 'utf8');
    const listed = [...source.matchAll(/places\(\s*[`']([^`']+)[`']/g)].flatMap(([, all = '']) =>
      all.trim().split(/\s+/),
    );
    const [, url = ''] = /webAddress = '([^']+)'/.exec(source) ?? [];
    const known = new Set(
      [...listed, url].flatMap((place) => place.split('/').map((_, at, all) => all.slice(0, at + 1).join('/'))),
    );
    expect(known.size).toBeGreaterThan(60);
    expect(placesIn(words.names).toSorted()).toEqual([...known].toSorted());
  });

  it('are not the same for two that can stand beside each other', () => {
    const twice = (names: Names): string[] => {
      const called = Object.values(names).map((one) => (typeof one === 'string' ? one : one.name));
      return [
        ...called.filter((name, index) => called.indexOf(name) !== index),
        ...Object.values(names).flatMap((one) => (typeof one === 'string' ? [] : twice(one.inside))),
      ];
    };
    expect(twice(words.names)).toEqual([]);
  });
});
