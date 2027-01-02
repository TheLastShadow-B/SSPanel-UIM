import type { FaultDetail, FaultPlace, Step } from '@panel/core';

/** All words that the operator gets from the worker stand in this file, in Chinese. They are plain text, without markup. */

/** A fault, as far as the words need it. */
export interface Told {
  readonly place: FaultPlace;
  /** What it is about: `node`, `entry`, `watcher`, `watchers`, `page` or `panel`. */
  readonly kind: string;
  /** Of `watchers`: only those in China. */
  readonly isInChina?: boolean;
  /** The name of the node or the watcher, or the address of the entry. */
  readonly name: string;
  readonly unstable: boolean;
  readonly detail: FaultDetail;
  readonly beganAt: number;
  /** The names of the nodes that it affects. */
  readonly affected: readonly string[];
}
type Some = readonly [Told, ...Told[]];

/** What the words are made with besides the faults. */
export interface Setting {
  readonly zone: string;
  /** What the operator calls each watcher. */
  readonly watchers: ReadonlyMap<number, string>;
  /** No watcher says anything, so nobody knows how the nodes are. */
  readonly isBlind: boolean;
  /** How many customers used the affected nodes in the last hour. */
  readonly customers: number;
}

/** Names beyond this number are only counted. */
const listed = 20;
/** Telegram takes 4,096 characters. */
const longest = 4000;

/**
 * A name as it can stand in a message: on one line, and not longer than one. What turns the direction of writing around
 * or cannot be seen could make a message say something else than it does.
 */
export function plain(name: string): string {
  const text = name
    .replace(/[\p{Cc}\p{Zl}\p{Zp}\s]+/gu, ' ')
    .replace(/[\p{Cf}\p{Cs}\p{Co}]/gu, '')
    .trim();
  const letters = Array.from(new Intl.Segmenter('zh').segment(text), ({ segment }) => segment);
  const short = letters.length > 60 ? `${letters.slice(0, 59).join('')}…` : text;
  // one letter can carry any number of marks
  return short.length > 200 ? `${short.slice(0, 200).toWellFormed()}…` : short || '（没有名字）';
}

const inOrder = new Intl.Collator('zh', { numeric: true });

function list(names: readonly string[]): string {
  const shown = [...names].sort(inOrder.compare).slice(0, listed).map(plain).join('、');
  return names.length > listed ? `${shown} 等 ${names.length} 个` : shown;
}

/** Day and time in the panel's time zone, such as 3月1日 09:31. */
function moment(at: number, zone: string, withDay = true): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(at * 1000));
  const part = (type: Intl.DateTimeFormatPartTypes): string => parts.find((one) => one.type === type)?.value ?? '';
  const time = `${part('hour')}:${part('minute')}`;
  return withDay ? `${Number(part('month'))}月${Number(part('day'))}日 ${time}` : time;
}

function lasting(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  if (minutes < 1) return '不到 1 分钟';
  const [days, hours, rest] = [Math.floor(minutes / 1440), Math.floor(minutes / 60) % 24, minutes % 60];
  if (days > 0) return hours > 0 ? `${days} 天 ${hours} 小时` : `${days} 天`;
  if (hours > 0) return rest > 0 ? `${hours} 小时 ${rest} 分钟` : `${hours} 小时`;
  return `${rest} 分钟`;
}

/** From when to when, and how long. Where the clock was set back in between, nobody knows how long. */
function period(from: number, to: number, zone: string): string {
  if (from >= to) return `到 ${moment(to, zone)}`;
  const sameDay = moment(from, zone).split(' ')[0] === moment(to, zone).split(' ')[0];
  return `${moment(from, zone)} 至 ${moment(to, zone, !sameDay)}，共 ${lasting(to - from)}`;
}

/** What is wrong, for one and for several of the same kind. */
function headline(faults: Some): string {
  const [{ place, kind, name, unstable, detail, isInChina }] = faults;
  const several = faults.length > 1 ? faults.length : undefined;
  const one = plain(name);
  const unit = { node: '个节点', entry: '个入口', watcher: '个观察点' }[kind] ?? '处';
  if (kind === 'watchers') return isInChina === true ? '国内的观察点都已停用' : '所有观察点都已停用';
  if (unstable) return several ? `${several} ${unit}时好时坏` : `时好时坏：${one}`;
  switch (place) {
    case 'node':
      return several ? `${several} 个节点故障` : `节点故障：${one}`;
    case 'china':
      if (kind === 'entry') return several ? `国内连不上 ${several} 个入口` : `国内连不上入口：${one}`;
      return several ? `国内连不上 ${several} 个节点` : `国内连不上节点：${one}`;
    case 'entry':
      if (kind === 'entry') return several ? `${several} 个入口故障` : `入口故障：${one}`;
      return several ? `部分入口连不上 ${several} 个节点` : `部分入口连不上节点：${one}`;
    case 'watcher':
      if (kind === 'node') return several ? `国外观察点连不上 ${several} 个节点` : `国外观察点连不上节点：${one}`;
      if (detail.trouble === 'silent') return several ? `${several} 个观察点没有消息` : `观察点没有消息：${one}`;
      if (detail.trouble === 'idle')
        return several ? `${several} 个观察点没有测试任何节点` : `观察点没有测试任何节点：${one}`;
      return several ? `${several} 个观察点连不上任何节点` : `观察点连不上任何节点：${one}`;
    case 'page':
      return `测试网页打不开：${one}`;
    case 'panel':
      if (kind === 'panel') return '所有节点都没有向面板报到';
      return several ? `${several} 个节点没有向面板报到` : `节点没有向面板报到：${one}`;
  }
}

/** How far the best connection got, and what that says about where to look. */
const broken: Readonly<Record<Step, string>> = {
  nothing: '域名解析不出地址',
  name: '端口连不上',
  connection: '端口连得上，节点不接受登录',
  sign_in: '登录得上，网页打不开',
  page: '',
};
const look: Readonly<Record<Step, string>> = {
  nothing: '域名的解析记录',
  name: '机器是否在线，XrayR 是否在运行，端口是否被封',
  connection: 'XrayR 的日志，节点的协议和密钥设置',
  sign_in: '节点机器自己的出口网络',
  page: '',
};

/** Where it broke. */
function place(faults: Some, { watchers }: Setting): string[] {
  const [{ place: where, kind, detail }] = faults;
  const sorts = [...new Set(faults.map((fault) => fault.detail.reached))];
  // of several that broke in different places there is nothing to say in one line
  const reached = sorts.length === 1 ? sorts[0] : undefined;
  const lines: string[] = [];
  if (reached !== undefined && broken[reached] !== '') lines.push(`断在：${broken[reached]}`);
  const from = [...new Set(faults.flatMap((fault) => fault.detail.watchers ?? []))];
  if (kind !== 'watcher' && from.length > 0) {
    const isEverywhere = from.length > 1 && [...watchers.keys()].every((id) => from.includes(id));
    lines.push(
      isEverywhere ? '所有观察点都连不上' : `连不上的观察点：${list(from.map((id) => watchers.get(id) ?? String(id)))}`,
    );
  }
  if (where === 'entry' && kind === 'node' && detail.entries && faults.length === 1) {
    lines.push(`连不上的入口：${list(detail.entries)}`);
  }
  if (faults.every((fault) => fault.detail.works === true)) {
    if (where === 'china') lines.push('从国外还能用');
    if (where === 'entry') lines.push('从其他入口还能用');
    if (where === 'watcher') lines.push('从其他观察点还能用');
  }
  return lines;
}

/** What it means for customers and for the books. */
function effect(faults: Some, { customers, isBlind }: Setting): string[] {
  const [{ place: where, kind, detail, isInChina }] = faults;
  if (kind === 'watchers') {
    return [
      isInChina === true
        ? '现在没有人从国内测试节点，国内连不上时不会有通知'
        : '现在没有人测试节点，只有节点不向面板报到时才会有通知',
      '停用到期后会自动恢复',
    ];
  }
  const affected = [...new Set(faults.flatMap((fault) => fault.affected))];
  const lines: string[] = [];
  if (kind === 'entry' || kind === 'panel') lines.push(`影响 ${affected.length} 个节点：${list(affected)}`);
  if (where === 'panel') {
    if (kind === 'node' && faults.every((fault) => fault.detail.works === true)) lines.push('客户还能用');
    lines.push('这段时间流量没有记录，封禁不会生效');
  }
  if (kind === 'watcher') {
    const isUnknown = isBlind || detail.alone === true;
    lines.push(isUnknown ? '现在没有人能测试节点，节点状态不明' : '其他观察点照常测试节点');
    // then the watcher is not the only thing that can be wrong, and the other one weighs more
    if (detail.aloneInChina === true) lines.push('也可能是所有节点在国内都被封：没有第二个国内观察点可以对照');
  } else {
    lines.push(customers > 0 ? `最近一小时 ${customers} 位客户用过` : '最近一小时没有客户用过');
  }
  return lines;
}

/** What to look at first. */
function advice(faults: Some): string[] {
  const [{ place: where, kind, detail }] = faults;
  if (kind === 'watchers') return [];
  if (kind === 'watcher') {
    if (detail.trouble === 'silent') return ['先看：观察点的机器是否在线'];
    if (detail.trouble === 'idle') return ['先看：测试用的客户账号是否过期或停用，观察点的日志'];
    return [
      detail.aloneInChina === true
        ? '先看：用国内的网络连一个节点试试，再看观察点机器自己的网络'
        : '先看：观察点机器自己的网络',
    ];
  }
  if (where === 'panel') {
    return [kind === 'panel' ? '先看：面板的域名、证书和前面的网页服务器' : '先看：节点机器到面板的网络，XrayR 的日志'];
  }
  if (where === 'china') return ['先看：地址是否被封，三网测速是否正常'];
  if (kind === 'entry') return ['先看：入口机器是否在线，转发是否在运行'];
  const reached = faults.every((fault) => fault.detail.reached === detail.reached) ? detail.reached : undefined;
  return reached === undefined || look[reached] === '' ? [] : [`先看：${look[reached]}`];
}

/** Several of a kind have their names on a line of their own, and one has it in the first line. */
const names = (faults: readonly Told[]): string[] => (faults.length > 1 ? [list(faults.map(({ name }) => name))] : []);

const message = (...lines: readonly (string | readonly string[])[]): string => {
  const text = lines.flat().join('\n');
  // a letter that is cut in half would make Telegram refuse the whole message
  return text.length > longest ? `${text.slice(0, longest).toWellFormed()}…` : text;
};

/** The first message about faults of the same kind. */
export function began(faults: Some, setting: Setting): string {
  const since = Math.min(...faults.map(({ beganAt }) => beganAt));
  return message(
    headline(faults),
    names(faults),
    `从 ${moment(since, setting.zone)} 开始`,
    place(faults, setting),
    faults[0].unstable ? ['一小时内反复多次，安静一小时后才算恢复'] : [],
    effect(faults, setting),
    advice(faults),
  );
}

/** What has become of a fault that the operator was told about. */
export interface Ended extends Told {
  readonly endedAt: number;
  readonly reason: 'over' | 'hidden' | 'deleted' | 'not_tested' | 'not_watched';
}

const called = (faults: readonly Told[]): string => {
  const [first] = faults;
  if (!first) return '';
  if (first.kind === 'panel') return '节点又能向面板报到';
  if (first.kind === 'watchers') return first.isInChina === true ? '国内又有观察点在测试节点' : '又有观察点在测试节点';
  const unit = { node: '个节点', entry: '个入口', watcher: '个观察点' }[first.kind] ?? '处';
  return faults.length > 1 ? `${faults.length} ${unit}` : plain(first.name);
};

const reasons = {
  hidden: '节点已隐藏',
  deleted: '节点已删除',
  not_tested: '已没有节点使用这个入口',
  not_watched: '看到故障的观察点已停用，或者不再测试这里',
} as const;

/** The end of some or all of what one message was about. `left`: those of them that are still open. */
export function ended(faults: readonly [Ended, ...Ended[]], left: readonly Told[], zone: string): string {
  const over = faults.filter(({ reason }) => reason === 'over');
  const dropped = faults.filter(({ reason }) => reason !== 'over');
  const first = over.length > 0 ? over : dropped;
  const verb = over.length === 0 ? '不再监测' : over.every(({ unstable }) => unstable) ? '恢复稳定' : '恢复';
  return message(
    `${verb}：${called(first)}`,
    names(first),
    over.length > 0
      ? period(Math.min(...over.map(({ beganAt }) => beganAt)), Math.max(...over.map(({ endedAt }) => endedAt)), zone)
      : [],
    dropped
      .map((fault) => {
        const reason =
          fault.reason === 'over' ? '' : fault.kind === 'watcher' ? '观察点已停用或删除' : reasons[fault.reason];
        return over.length > 0 || dropped.length > 1
          ? `不再监测 ${plain(fault.name)}：${reason}`
          : `原因：${reason}，故障没有确认恢复`;
      })
      .slice(0, listed),
    left.length > 0 ? [`还没有恢复：${list(left.map(({ name }) => name))}`] : [],
  );
}

/** What is still open, once in a while. `unknown`: those of them of which nobody knows how they are now. */
export function reminded(faults: Some, unknown: readonly Told[], now: number, zone: string): string {
  const since = Math.min(...faults.map(({ beganAt }) => beganAt));
  const [{ kind }] = faults;
  return message(
    `仍未恢复：${kind === 'panel' ? '节点没有向面板报到' : called(faults)}`,
    names(faults),
    since > now ? `从 ${moment(since, zone)} 开始` : `从 ${moment(since, zone)} 开始，已经 ${lasting(now - since)}`,
    unknown.length === 0
      ? []
      : [
          unknown.length === faults.length
            ? '现在状态不明：没有新的测试结果'
            : `现在状态不明：${list(unknown.map(({ name }) => name))}`,
        ],
  );
}
