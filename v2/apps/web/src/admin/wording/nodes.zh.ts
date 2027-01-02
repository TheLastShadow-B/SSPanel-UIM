import type { CarrierName, Protocol } from '../nodes/answers.ts';
import type { Condition, Kind } from '../nodes/condition.ts';
import { connectivityZh } from './node-connectivity.zh.ts';
import { overviewZh } from './node-overview.zh.ts';
import { settingsZh } from './node-settings.zh.ts';

const carriers: Record<CarrierName, string> = { telecom: '电信', unicom: '联通', mobile: '移动' };

const conditions: Record<Exclude<Condition, 'carrier_down' | 'carrier_slow'>, string> = {
  online: '正常',
  offline: '离线',
  late: '上报中断',
  never: '从未上线',
  hidden: '已隐藏',
  awaited: '等待上报',
  out_of_traffic: '流量用尽',
  not_measured: '暂无测量',
  gone: '已删除',
};

const kinds: Record<Kind, string> = {
  offline: conditions.offline,
  problem: '有问题',
  fine: conditions.online,
  hidden: conditions.hidden,
  awaited: conditions.awaited,
};

const protocols: Record<Protocol, string> = {
  shadowsocks: 'Shadowsocks',
  shadowsocks_2022: 'Shadowsocks 2022',
  tuic: 'TUIC',
  wireguard: 'WireGuard',
  vmess: 'VMess',
  vless: 'VLESS',
  trojan: 'Trojan',
  hysteria2: 'Hysteria2',
  unknown: '未知协议',
};

/** What the operator's list of nodes says. Each state has four signs at most, so that a phone has room for it. */
export const nodesZh = {
  node: '节点',
  /** Its name has nothing that can be seen. Its number stands behind it. */
  unnamed: '未命名',
  none: '还没有节点。',
  failed: '节点没有加载成功',
  busy: '服务器正忙，正在重试。',
  columns: { name: '名称', state: '状态', ...carriers, users: '人数', traffic: '流量', limit: '限额' },
  conditions,
  kinds,
  carriers,
  carrierDown: '中断',
  carrierSlow: '缓慢',
  carrierOk: '正常',
  unmeasured: '无数据',
  notTested: '未测',
  /** Instead of the carrier, when it is so for several. */
  severalCarriers: '线路',
  users: (count: number) => `${count} 人`,
  noLimit: '不限',
  /** The line above the list. */
  counts: {
    name: '节点概况',
    of: (kind: string, count: number) => `${kind} ${count}`,
  },
  /** Many nodes stopped at once. How long ago stands between the first two parts. */
  outage: {
    who: (count: number) => `${count} 个节点在`,
    what: '几乎同时停止上报，',
    why: '问题可能在面板或它的网络，不在节点。',
  },
  /** What has happened to nodes, said to those who only hear the page. */
  news: {
    offline: (who: string) => `${who}已离线。`,
    back: (who: string) => `${who}恢复在线。`,
    hidden: (who: string) => `${who}已隐藏。`,
    gone: (who: string) => `${who}已被删除。`,
    named: (names: readonly string[]) => `${names.join('、')} `,
    several: (count: number) => `${count} 个节点`,
    /** One of them matters more than the others: it is open. */
    severalWith: (name: string, count: number) => `${name} 等 ${count} 个节点`,
  },
  filters: {
    state: '状态',
    protocol: '协议',
    protocols,
    country: '地区',
    noCountry: '未标明',
    level: '等级',
    levelOf: (level: string) => `等级 ${level}`,
    group: '分组',
    groupOf: (group: string) => (group === '0' ? '所有分组' : `分组 ${group}`),
    visible: '可见',
    isVisible: '客户可见',
    isHidden: '已隐藏',
  },
  /** How old what the page shows is, when it is not new any more. How long ago stands between the two parts. */
  freshness: {
    name: '状态更新',
    ofOne: '详情更新',
    asking: '正在更新，这是',
    away: '连不上服务器，这是',
    failed: '状态没有更新成功，这是',
    busy: '服务器正忙，这是',
    signedOut: '登录已失效，这是',
    end: '的状态。',
    waiting: '正在等待节点上报。',
  },
  /** One node beside the list. */
  open: {
    missing: '没有这个节点。',
    gone: '这个节点已被删除。',
    never: '还没有上报过。',
    hidden: '客户看不到这个节点，它也不会上报。',
    notMeasured: '线路测量已开启，但没有收到结果。',
    usedUp: (used: string, limit: string) => `已用 ${used}，限额 ${limit}。`,
    fine: '没有问题。',
  },
  /** The parts of it. */
  parts: { overview: '概览', settings: '设置', connectivity: '连通性' },
  overview: overviewZh,
  settings: settingsZh,
  connectivity: connectivityZh,
};
