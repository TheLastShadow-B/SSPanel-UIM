import type { Rate } from '../nodes/one/answers.ts';

/** What the overview of an open node says, as far as the list has no word for it. */
export const overviewZh = {
  failed: '节点详情没有加载成功',
  troubles: {
    name: '异常记录',
    failed: '线路记录没有加载成功',
    // less than a minute is written with a word in front already
    since: (begin: string, what: string, length: string) =>
      `${begin} 起，${what}，${/^\d/.test(length) ? '已 ' : ''}${length}`,
    /** It was so already when the 24 hours began. */
    sinceBefore: (begin: string, what: string, length: string) => `${begin} 之前开始，${what}，超过 ${length}`,
    over: (span: string, what: string, length: string) => `${span}，${what}，${length}`,
    overFromBefore: (span: string, what: string, length: string) => `${span}，${what}，超过 ${length}`,
    /** Nobody knows when it ended: nothing was measured after the last time that it was so. */
    lastSeen: (begin: string, what: string, last: string) => `${begin} 起，${what}，${last} 后没有测量`,
    lastSeenFromBefore: (begin: string, what: string, last: string) => `${begin} 之前开始，${what}，${last} 后没有测量`,
    /** Only one round said it. */
    seenOnce: (begin: string, what: string) => `${begin} 起，${what}，之后没有测量`,
    all: (count: number) => `查看全部 ${count} 次`,
  },
  lastCheckIn: '最后上报',
  never: '从未',
  carriers: '线路',
  reset: '流量清零',
  noReset: '不自动清零',
  resetOn: (day: number) => `每月 ${day} 日`,
  resetNever: (day: number) => `设置有误：没有 ${day} 日，不会清零`,
  rate: {
    name: '倍率',
    times: (rate: number) => `${rate} 倍`,
    hours: ({
      min,
      min_hour,
      max,
      max_hour,
    }: Pick<NonNullable<Rate['dynamic']>, 'min' | 'min_hour' | 'max' | 'max_hour'>) =>
      `${min_hour} 点最低 ${min} 倍，${max_hour} 点最高 ${max} 倍`,
    curves: { linear: '，匀速变化', logistic: '，曲线变化' },
    notInUse: (hours: string) => `时段设置有误，没有使用：${hours}`,
    unreadable: '时段设置读不出来，没有使用',
  },
  speed: '限速',
  speedOf: (mbps: number) => `${mbps} Mbps`,
  everyGroup: '所有分组',
  countryOf: (country: string, source: 'set' | 'recognised') =>
    `${country}，${source === 'set' ? '手动填写' : '从名称识别'}`,
  unknownProtocol: (number: number) => `未知协议，编号 ${number}`,
  address: '地址',
  noAddress: '未填写',
};
