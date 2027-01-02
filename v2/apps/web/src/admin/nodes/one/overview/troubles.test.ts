import { describe, expect, it } from 'vitest';
import { componentsZh } from '../../../../wording/shared.zh.ts';
import { zh } from '../../../wording/zh.ts';
import type { NodeRow } from '../../answers.ts';
import { nodesFrom } from '../../nodes-now.ts';
import type { Connectivity } from '../answers.ts';
import { troubleText } from './trouble-list.tsx';
import { troublesOf } from './troubles.ts';

const now = Date.parse('2026-03-01T09:30:00+08:00');
/** A time of the day of these tests, or of another one. */
const at = (time: string, day = '03-01'): string => `2026-${day}T${time}:00+08:00`;
const fine = { state: 'ok', latency_ms: 40 } as const;
const down = { state: 'down', latency_ms: null } as const;
const slow = { state: 'slow', latency_ms: 400 } as const;

function node(given: Partial<Pick<NodeRow, 'carriers' | 'problem' | 'visible'>>, state: NodeRow['status']['state']) {
  const row: NodeRow = {
    id: 1,
    name: 'HK 1',
    visible: true,
    address: '1.example.com',
    country: 'HK',
    protocol: 'vless',
    level: 0,
    group: 0,
    status: { state, last_check_in: state === 'never' ? null : at('08:43'), users_online: 0 },
    traffic: { used_bytes: 1, limit_bytes: null, reset_day: null },
    carriers: { telecom: fine, unicom: fine, mobile: fine },
    problem: null,
    ...given,
  };
  const [only] = nodesFrom([row], { before: undefined, wasAway: false, at: now, listAt: now }).nodes;
  if (!only) throw new Error('there is no node');
  return only;
}

function day(troubles: Connectivity['troubles'], lastMeasured: string | null = at('09:29')): Connectivity {
  const carrier = { ...fine, availability_percent: 100, coverage_percent: 100, cells: [], targets: [] };
  return {
    enabled: true,
    threshold_ms: 250,
    interval_seconds: 60,
    last_measured: lastMeasured,
    from: at('09:30', '02-28'),
    to: at('09:30'),
    cell_minutes: 15,
    carriers: { telecom: carrier, unicom: carrier, mobile: carrier },
    troubles,
  };
}
const says = (...given: Parameters<typeof troublesOf>): readonly string[] =>
  troublesOf(...given).map((trouble) => troubleText(trouble, now, zh.nodes, componentsZh));

describe('what is wrong with a node, and since when', () => {
  it('names what is wrong now before what is over, whatever began later', () => {
    const wrong = node({ carriers: { telecom: slow, unicom: down, mobile: fine }, problem: 'carrier_down' }, 'online');
    expect(
      says(
        wrong,
        day([
          { carrier: 'mobile', state: 'down', from: at('09:20'), to: at('09:25') },
          { carrier: 'telecom', state: 'slow', from: at('06:00'), to: null },
          { carrier: 'unicom', state: 'down', from: at('08:00'), to: null },
          { carrier: 'unicom', state: 'down', from: at('03:10'), to: at('04:40') },
        ]),
      ),
    ).toEqual([
      '08:00 起，联通中断，已 90 分钟',
      '06:00 起，电信缓慢，已 3 小时 30 分钟',
      '09:20 至 09:25，移动中断，5 分钟',
      '03:10 至 04:40，联通中断，90 分钟',
    ]);
  });

  it('says what the list knows while nobody knows since when', () => {
    const wrong = node({ carriers: { telecom: fine, unicom: down, mobile: fine }, problem: 'carrier_down' }, 'online');
    expect(says(wrong, undefined)).toEqual(['联通中断']);
    expect(says(wrong, day([]))).toEqual(['联通中断']);
    // a line that is slow since this morning is not down since then
    expect(says(wrong, day([{ carrier: 'unicom', state: 'slow', from: at('06:00'), to: null }]))).toEqual(['联通中断']);
  });

  it('does not call the beginning of the 24 hours the beginning of a trouble', () => {
    const wrong = node({ carriers: { telecom: down, unicom: fine, mobile: fine }, problem: 'carrier_down' }, 'online');
    const from = at('09:30', '02-28');
    expect(
      says(
        wrong,
        day([
          { carrier: 'telecom', state: 'down', from, to: null },
          { carrier: 'mobile', state: 'slow', from, to: at('09:45', '02-28') },
        ]),
      ),
    ).toEqual(['昨天 09:30 之前开始，电信中断，超过 24 小时', '昨天 09:30 至 09:45，移动缓慢，超过 15 分钟']);
  });

  it('counts silence from the last check-in, and keeps what was over before it', () => {
    const over = { carrier: 'unicom', state: 'down', from: at('03:10'), to: at('04:40') } as const;
    expect(says(node({ problem: 'offline' }, 'offline'), day([over]))).toEqual([
      '08:43 起，离线，已 47 分钟',
      '03:10 至 04:40，联通中断，90 分钟',
    ]);
  });

  it('shows that nothing is measured like any other problem', () => {
    const unmeasured = node({ problem: 'not_measured' }, 'online');
    expect(says(unmeasured, day([], at('09:10')))).toEqual(['09:10 起，暂无测量，已 20 分钟']);
    // without a round in the whole day a sentence stands there instead
    expect(says(unmeasured, day([], null))).toEqual([]);
  });

  it('has nothing to say about one that is fine, new or hidden', () => {
    expect(says(node({}, 'online'), day([]))).toEqual([]);
    expect(says(node({}, 'never'), day([]))).toEqual([]);
    expect(says(node({ visible: false }, 'offline'), day([]))).toEqual([]);
  });
});
