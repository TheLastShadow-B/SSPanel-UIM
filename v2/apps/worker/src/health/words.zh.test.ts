import { describe, expect, test } from 'vitest';
import * as words from './words.zh.ts';

const at = (time: string): number => new Date(time).getTime() / 1000;
const zone = 'Asia/Shanghai';
const began = at('2026-03-01T15:50:00Z');
const fault = (name: string, more: Partial<words.Told> = {}): words.Told => ({
  ...{ place: 'node', kind: 'node', name, unstable: false, beganAt: began, affected: [name] },
  detail: { entries: ['192.0.2.1'], watchers: [1, 2], reached: 'sign_in' },
  ...more,
});
const setting: words.Setting = {
  zone,
  watchers: new Map([
    [1, '上海'],
    [2, '东京'],
  ]),
  isBlind: false,
  customers: 12,
};

test('the first message: what and how bad, since when, where, how many customers, and what to look at', () => {
  expect(words.began([fault('香港 01')], setting)).toBe(
    [
      '节点故障：香港 01',
      '从 3月1日 23:50 开始',
      '断在：登录得上，网页打不开',
      '所有观察点都连不上',
      '最近一小时 12 位客户用过',
      '先看：节点机器自己的出口网络',
    ].join('\n'),
  );
});

test('times are those of the panel, and the day is named again when it is another one', () => {
  const end = (endedAt: number) => ({ ...fault('香港 01'), endedAt, reason: 'over' as const });
  expect(words.ended([end(at('2026-03-01T17:10:00Z'))], [], zone)).toBe(
    '恢复：香港 01\n3月1日 23:50 至 3月2日 01:10，共 1 小时 20 分钟',
  );
  expect(words.ended([end(at('2026-03-01T15:55:00Z'))], [], 'UTC')).toContain('3月1日 15:50 至 15:55，共 5 分钟');
  expect(words.ended([end(at('2026-03-04T17:10:00Z'))], [], zone)).toContain('共 3 天 1 小时');
  // the clock was set back in between
  expect(words.ended([end(at('2026-03-01T14:55:00Z'))], [], zone)).toBe('恢复：香港 01\n到 3月1日 22:55');
});

describe('a name is data', () => {
  test('it stays on one line, and nothing in it turns the writing around or hides', () => {
    expect(words.plain('a\u202Eb\u2066c\u200Bd\u0007e\r\n\tf')).toBe('abcd e f');
    expect(words.plain(' \n ')).toBe('（没有名字）');
    expect(words.plain('🇭🇰 香港 01')).toBe('🇭🇰 香港 01');
  });

  test('it is cut when it is longer than a line, and between letters', () => {
    expect(words.plain('港'.repeat(60))).toBe('港'.repeat(60));
    expect(words.plain('👨‍👩‍👧'.repeat(61))).toMatch(/…$/);
    expect(words.plain('港'.repeat(61))).toBe(`${'港'.repeat(59)}…`);
  });
});

test('a letter with hundreds of marks on it, or one that is cut in half, does not spoil the message', () => {
  const marked = `a${'\u0301'.repeat(5000)}`;
  expect(words.plain(marked).length).toBeLessThan(210);
  const all = Array.from({ length: 30 }, (_, index) => fault(`${index}${'😀\u0301'.repeat(66)}`));
  const [first = fault(''), ...rest] = all;
  const text = words.began([first, ...rest], setting);
  expect(text.length).toBeLessThan(4096);
  expect(text.isWellFormed()).toBe(true);
});

test('a message about hundreds of nodes fits into one of Telegram, and counts those that it does not name', () => {
  const names = Array.from({ length: 300 }, (_, index) => `${'很长的名字'.repeat(40)} ${index}`);
  const [first = '', ...rest] = names;
  const all = [fault(first), ...rest.map((name) => fault(name))] as const;
  const text = words.began(all, setting);
  expect(text.split('\n')[0]).toBe('300 个节点故障');
  expect(text).toContain('等 300 个');
  expect(text.length).toBeLessThan(4096);
  expect(words.reminded(all, all, began + 7200, zone).length).toBeLessThan(4096);
});

test('of watchers it says whether anybody still tests the nodes', () => {
  const silent = fault('上海', { place: 'watcher', kind: 'watcher', detail: { trouble: 'silent' }, affected: [] });
  expect(words.began([silent], setting)).toContain('其他观察点照常测试节点');
  expect(words.began([silent], { ...setting, isBlind: true })).toContain('节点状态不明');
  expect(words.began([silent], setting)).not.toContain('客户');
});

test('of the only watcher in China from which everything fails it says that it may also be the nodes', () => {
  const cutOff = (more: object) =>
    fault('上海', { place: 'watcher', kind: 'watcher', detail: { trouble: 'cut_off', ...more }, affected: [] });
  expect(words.began([cutOff({ aloneInChina: true })], setting)).toBe(
    [
      '观察点连不上任何节点：上海',
      '从 3月1日 23:50 开始',
      '其他观察点照常测试节点',
      '也可能是所有节点在国内都被封：没有第二个国内观察点可以对照',
      '先看：用国内的网络连一个节点试试，再看观察点机器自己的网络',
    ].join('\n'),
  );
  expect(words.began([cutOff({})], setting)).not.toContain('被封');
});
