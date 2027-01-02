import { describe, expect, it } from 'vitest';
import { componentsZh } from '../../../../wording/shared.zh.ts';
import { zh } from '../../../wording/zh.ts';
import type { CarrierName, NodeRow } from '../../answers.ts';
import { nodesFrom } from '../../nodes-now.ts';
import type { Connectivity } from '../answers.ts';
import { troubleText } from '../overview/trouble-list.tsx';
import {
  allTroublesOf,
  clockOf,
  dayText,
  gapsOf,
  gapText,
  hasDay,
  measuredText,
  targetNames,
  type CellState,
} from './day.ts';

const now = Date.parse('2026-03-01T09:32:00+08:00');
const at = (time: string, day = '03-01'): string => `2026-${day}T${time}:00+08:00`;
const fine = { state: 'ok', latency_ms: 40 } as const;
const down = { state: 'down', latency_ms: null } as const;
const unknown = { state: 'unknown', latency_ms: null } as const;
const notTested = { state: 'not_tested', latency_ms: null } as const;

type Line = Connectivity['carriers'][CarrierName];
/** The cells of a day that is fine, but for these: the number of the first one, how many, and how they are. */
function line(...different: readonly (readonly [first: number, count: number, state: CellState])[]): Line {
  const stateOf = (cell: number): CellState =>
    different.find(([first, count]) => cell >= first && cell < first + count)?.[2] ?? 'ok';
  return {
    ...{ ...fine, availability_percent: 100, coverage_percent: 100, targets: [] },
    cells: Array.from({ length: 96 }, (_, cell) => ({
      ...{ state: stateOf(cell), successes: 0, attempts: 0, coverage_percent: 0 },
    })),
  };
}

function day(carriers: Partial<Connectivity['carriers']>, more: Partial<Connectivity> = {}): Connectivity {
  return {
    ...{ enabled: true, threshold_ms: 250, interval_seconds: 60, last_measured: at('09:31') },
    // the first cell begins at 09:45 and the last one at 09:30
    ...{ from: at('09:45', '02-28'), to: at('09:32'), cell_minutes: 15, troubles: [] },
    carriers: { telecom: line(), unicom: line(), mobile: line(), ...carriers },
    ...more,
  };
}

function node(given: Partial<Pick<NodeRow, 'carriers' | 'problem' | 'visible'>>, state: NodeRow['status']['state']) {
  const row: NodeRow = {
    ...{ id: 1, name: 'HK 1', visible: true, address: '1.example.com', country: 'HK', protocol: 'vless' },
    ...{ level: 0, group: 0, traffic: { used_bytes: 1, limit_bytes: null, reset_day: null } },
    status: { state, last_check_in: at('08:43'), users_online: 0 },
    carriers: { telecom: fine, unicom: fine, mobile: fine },
    problem: null,
    ...given,
  };
  const [only] = nodesFrom([row], { before: undefined, wasAway: false, at: now, listAt: now }).nodes;
  if (!only) throw new Error('there is no node');
  return only;
}

const gaps = (of: Connectivity, ...troubles: Parameters<typeof gapsOf>[1]): readonly string[] =>
  gapsOf(of, troubles).map((gap) => gapText(gap, now, zh.nodes, componentsZh));
const whole = (of: Connectivity, name: CarrierName = 'telecom', when = now): string =>
  dayText(of, name, when, zh.nodes, componentsZh);

describe('what the cells of a day say', () => {
  it('names the times that are alike once, each with its word', () => {
    const one = day({ telecom: line([0, 2, 'unknown'], [40, 1, 'slow'], [41, 6, 'down']) });
    expect(whole(one)).toBe(
      '电信最近 24 小时，每格 15 分钟：昨天 09:45 至 10:15，数据不足；昨天 10:15 至 19:45，正常；' +
        '昨天 19:45 至 20:00，缓慢；昨天 20:00 至 21:30，中断；昨天 21:30 起，正常。',
    );
  });

  it('never names a time that has not come: the last cell is not over', () => {
    expect(whole(day({ unicom: line([95, 1, 'down']) }), 'unicom')).toMatch(/至今天 09:30，正常；09:30 起，中断。$/);
  });

  it('is in the zone of the panel, whatever that is', () => {
    const inIndia = { from: '2026-02-28T07:15:00+05:30', to: '2026-03-01T07:02:00+05:30' };
    expect(whole(day({ telecom: line([0, 1, 'down']) }, inIndia))).toContain('昨天 07:15 至 07:30，中断');
    const inNewYork = { from: '2026-02-27T20:45:00-05:00', to: '2026-02-28T20:32:00-05:00' };
    expect(whole(day({ telecom: line([0, 1, 'down']) }, inNewYork))).toContain('昨天 20:45 至 21:00，中断');
    const inUtc = { from: '2026-02-28T01:45:00Z', to: '2026-03-01T01:32:00Z' };
    expect(whole(day({ telecom: line([0, 1, 'down']) }, inUtc))).toContain('昨天 01:45 至 02:00，中断');
  });

  it('puts the hours of the clock where they are', () => {
    expect(clockOf(day({}))).toEqual([
      { at: 9 / 96, time: '12:00' },
      { at: 33 / 96, time: '18:00' },
      { at: 57 / 96, time: '00:00' },
      { at: 81 / 96, time: '06:00' },
    ]);
    const atNoon = { from: at('12:00', '02-28'), to: at('11:50') };
    expect(clockOf(day({}, atNoon)).map((one) => one.at)).toEqual([0, 0.25, 0.5, 0.75]);
  });
});

describe('the times of which too little is known', () => {
  it('is one sentence when it is so for every carrier, and names the carriers otherwise, the newest first', () => {
    const one = day({
      telecom: line([4, 4, 'unknown'], [60, 2, 'unknown']),
      unicom: line([4, 4, 'unknown'], [60, 2, 'unknown']),
      mobile: line([4, 4, 'unknown'], [70, 1, 'unknown']),
    });
    expect(gaps(one)).toEqual([
      '03:15 至 03:30，移动数据不足',
      '00:45 至 01:15，电信、联通数据不足',
      '昨天 10:45 至 11:45，数据不足',
    ]);
  });

  it('does not count a carrier that nobody measures and nobody has measured', () => {
    const never = { ...line([0, 96, 'unknown']), ...notTested, availability_percent: null };
    const one = day({ telecom: line([4, 4, 'unknown']), unicom: line([4, 4, 'unknown']), mobile: never });
    expect(gaps(one)).toEqual(['昨天 10:45 至 11:45，数据不足']);
    expect([hasDay(one, 'mobile'), hasDay(one, 'unicom')]).toEqual([false, true]);
    // one whose targets were taken away has the day from before that
    const until = { ...line([50, 46, 'unknown']), ...notTested };
    expect(gaps(day({ mobile: until }))).toEqual(['昨天 22:15 起，移动数据不足']);
  });

  it('leaves out what the silence of the node says already, and only that', () => {
    const from = (first: number): Connectivity => {
      const silent = { ...line([first, 96 - first, 'unknown']), ...unknown };
      return day({ telecom: silent, unicom: silent, mobile: silent });
    };
    const offline = { what: 'offline', from: at('08:43'), isFromBefore: false, to: null, isEndKnown: false } as const;
    // the cells from 08:30, from 08:45, and from long before
    expect(gaps(from(91), offline)).toEqual([]);
    expect(gaps(from(92), offline)).toEqual([]);
    expect(gaps(from(80), offline)).toEqual(['05:45 起，数据不足']);
    expect(gaps(from(91))).toEqual(['08:30 起，数据不足']);
    const isDown = { ...offline, what: { carrier: 'telecom', state: 'down' } } as const;
    expect(gaps(from(91), isDown)).toEqual(['08:30 起，数据不足']);
  });
});

describe('everything that was wrong', () => {
  const troubles: Connectivity['troubles'] = [
    { carrier: 'mobile', state: 'slow', from: at('09:20'), to: at('09:25'), is_end_known: true },
    { carrier: 'unicom', state: 'down', from: at('08:00'), to: null, is_end_known: false },
    { carrier: 'telecom', state: 'down', from: at('03:10'), to: at('04:40'), is_end_known: true },
  ];
  const says = (...given: Parameters<typeof allTroublesOf>): readonly string[] =>
    allTroublesOf(...given).map((trouble) => troubleText(trouble, now, zh.nodes, componentsZh));
  const carriers = { telecom: fine, unicom: down, mobile: fine };
  const over = ['09:20 至 09:25，移动缓慢，5 分钟', '03:10 至 04:40，电信中断，90 分钟'];

  it('has what goes on first, and then the newest of what is over', () => {
    expect(says(node({ carriers, problem: 'carrier_down' }, 'online'), day({}, { troubles }))).toEqual([
      '08:00 起，联通中断，已 92 分钟',
      ...over,
    ]);
  });

  it('has the carrier that is down also while the node is silent, or hidden', () => {
    expect(says(node({ carriers, problem: 'late' }, 'late'), day({}, { troubles }))).toEqual([
      '08:43 起，上报中断，已 49 分钟',
      '08:00 起，联通中断，已 92 分钟',
      ...over,
    ]);
    expect(says(node({ carriers, visible: false }, 'online'), day({}, { troubles }))).toEqual([
      '08:00 起，联通中断，已 92 分钟',
      ...over,
    ]);
    const from = at('09:45', '02-28');
    const before = [{ carrier: 'unicom', state: 'down', from, to: null, is_end_known: false } as const];
    expect(says(node({ carriers, visible: false }, 'online'), day({}, { troubles: before }))).toEqual([
      '昨天 09:45 之前开始，联通中断，超过 23 小时 47 分钟',
    ]);
  });

  it('goes by the list when that knows better', () => {
    expect(says(node({}, 'online'), day({}, { troubles }))).toEqual(over);
  });
});

describe('the name of a target', () => {
  it('is its label, and its address where that is not enough', () => {
    const target = (label: string, address = '192.0.2.1', port = 80) => ({ label, address, port });
    expect(
      targetNames([target('北京'), target(' 上海 '), target('上海', '192.0.2.2'), target(' ', '2001:db8::1')]),
    ).toEqual(['北京', '上海 192.0.2.1:80', '上海 192.0.2.2:80', '[2001:db8::1]:80']);
  });

  it('goes by what can be seen of the label', () => {
    const names = (...labels: readonly string[]) =>
      targetNames(labels.map((label, index) => ({ label, address: '192.0.2.1', port: index })));
    // a space without a width, a mark for the direction, and a letter for a private use
    expect(names('\u200b', '\u200e\u00a0', '\ue000')).toEqual(['192.0.2.1:0', '192.0.2.1:1', '192.0.2.1:2']);
    const areAlike = (one: string, other: string): boolean => names(one, other)[0] === `${one} 192.0.2.1:0`;
    expect(areAlike('同名', '同\u200b名')).toBe(true);
    expect(areAlike('同名 1', '同名\u00a0\u200b 1')).toBe(true);
    expect(areAlike('同名 1', '同名\t1')).toBe(true);
    expect(areAlike('caf\u00e9', 'cafe\u0301')).toBe(true);
    expect(areAlike('同名 1', '同名1')).toBe(false);
    expect(areAlike('北京', '南京')).toBe(false);
  });
});

describe('how much of the day was measured', () => {
  it('is said where it is not nearly all, and never as more than it is', () => {
    const says = (percent: number): string | undefined => measuredText(percent, zh.nodes)?.replaceAll(/\s/g, ' ');
    expect([100, 95, 94.9, 50, 4.2, 1, 0.9, 0].map(says)).toEqual([
      ...[undefined, undefined, '只测了 94%', '只测了 50%', '只测了 4%', '只测了 1%', '只测了不到 1%', '只测了不到 1%'],
    ]);
  });
});
