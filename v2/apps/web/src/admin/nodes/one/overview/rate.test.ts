import { describe, expect, it } from 'vitest';
import { zh } from '../../../wording/zh.ts';
import { rateText } from './rate.ts';

const words = zh.nodes.overview;
const hours = { in_use: true, curve: 'linear', max: 2.5, max_hour: 22, min: 0.5, min_hour: 4 } as const;

describe('the rate of a node', () => {
  it('is the one that counts now, with its hours when billing uses them', () => {
    expect(rateText({ mode: 'fixed', value: 1.33, now: 1.33, dynamic: null }, words)).toEqual({
      value: '1.33 倍',
      more: null,
    });
    expect(rateText({ mode: 'dynamic', value: 3, now: 1.39, dynamic: hours }, words)).toEqual({
      value: '1.39 倍',
      more: '4 点最低 0.5 倍，22 点最高 2.5 倍，匀速变化',
    });
  });

  it('says that the hours are not used, and never shows a rate that does not count', () => {
    expect(rateText({ mode: 'dynamic', value: 3, now: 1, dynamic: { ...hours, in_use: false } }, words)).toEqual({
      value: '1 倍',
      more: '时段设置有误，没有使用：4 点最低 0.5 倍，22 点最高 2.5 倍',
    });
    expect(rateText({ mode: 'dynamic', value: 3, now: 0, dynamic: null }, words)).toEqual({
      value: '0 倍',
      more: '时段设置读不出来，没有使用',
    });
  });
});
