/** What the connectivity of an open node says, as far as the list and the overview have no word for it. */
export const connectivityZh = {
  failed: '线路记录没有加载成功',
  off: '这个节点没有开启线路测量。',
  noTargets: '这个节点的测量分组里没有目标。',
  lines: '三家线路',
  availability: '可用率',
  /** The share of the rounds, and how much of the day was measured where that is little. Each keeps to one line. */
  share: (percent: string, measured: string | null) =>
    `可用率\u00a0${percent}${measured === null ? '' : `，${measured}\u00a0的时间`}`,
  /** In whole percent. */
  measured: (percent: number) => `只测了${percent < 1 ? '不到\u00a01' : `\u00a0${percent}`}%`,
  /** Too little was measured to say how the line was, or nothing. */
  unknown: '数据不足',
  over: (span: string, what: string) => `${span}，${what}`,
  since: (begin: string, what: string) => `${begin} 起，${what}`,
  /** All cells of a carrier, for those who do not see them. */
  whole: (carrier: string, parts: readonly string[]) => `${carrier}最近 24 小时，每格 15 分钟：${parts.join('；')}。`,
  /** The times of which too little is known. */
  gaps: '数据不足的时段',
  severalCarriers: (names: readonly string[]) => names.join('、'),
  targets: '测量目标',
  carrier: '线路',
  target: '目标',
  now: '现在',
};
