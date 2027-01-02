/** The settings of a node that is open, and what has to be seen of them, worked out from the rows of the database alone. */
import { sql } from '@panel/db';
import type { Page } from 'playwright';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import Lock from 'reicon-react/icons/Lock';
import { expect } from './expect.ts';
import { openNode } from './nodes.ts';
import type { World } from './world.ts';

/** What an operator reads in place of the name that is written. */
interface Known {
  readonly name: string;
  /** What may be seen of it: everything, nothing, or only the host of an address on the web. */
  readonly shown: 'all' | 'none' | 'host';
  /** It holds others. */
  readonly inside?: Names;
}
type Names = Readonly<Record<string, Known>>;
const open = (name: string): Known => ({ name, shown: 'all' });
const secret = (name: string): Known => ({ name, shown: 'none' });
const group = (name: string, inside: Names = {}): Known => ({ name, shown: 'all', inside });

const webSocket: Names = {
  path: open('路径'),
  headers: group('请求头', { Host: open('域名') }),
};
const grpc: Names = {
  'grpc-service-name': open('服务名'),
  serviceName: open('服务名（serviceName）'),
};
const plugin: Names = { mode: open('混淆方式'), host: open('混淆域名') };

/** In the order in which they stand on the page. */
const names: Names = {
  offset_port_user: open('客户连接端口'),
  offset_port_node: open('节点监听端口'),
  host: open('域名'),
  sni: open('SNI'),
  network: open('传输方式'),
  path: open('路径'),
  servicename: open('gRPC 服务名'),
  security: open('传输加密'),
  tls: open('启用 TLS'),
  enable_vless: open('启用 VLESS'),
  enable_xtls: open('启用 XTLS'),
  enable_reality: open('启用 REALITY'),
  flow: open('流控'),
  fingerprint: open('客户端指纹'),
  allow_insecure: open('跳过证书验证'),
  verify_cert: open('验证证书'),
  method: open('加密方式'),
  server_key: secret('服务端密钥'),
  encryption: open('数据加密'),
  congestion_control: open('拥塞控制'),
  udp: open('支持 UDP'),
  uot: open('用 TCP 传输 UDP'),
  obfs: open('混淆方式'),
  plugin: open('插件'),
  header: secret('伪装请求头'),
  'ws-opts': group('WebSocket', webSocket),
  ws_opts: group('WebSocket（ws_opts）', webSocket),
  'grpc-opts': group('gRPC', grpc),
  grpc_opts: group('gRPC（grpc_opts）', grpc),
  'h2-opts': group('HTTP/2'),
  h2_opts: group('HTTP/2（h2_opts）'),
  'http-opts': group('HTTP'),
  http_opts: group('HTTP（http_opts）'),
  'reality-opts': group('REALITY', {
    dest: open('目标地址'),
    server_names: open('可用域名'),
    public_key: open('公钥'),
    private_key: secret('私钥'),
    short_ids: open('短 ID'),
    min_client_ver: open('客户端最低版本'),
    max_client_ver: open('客户端最高版本'),
    max_time_diff: open('最大时间差（毫秒）'),
    proxy_protocol_ver: open('PROXY 协议版本'),
  }),
  plugin_option: group('插件选项', plugin),
  'plugin-opts': group('插件选项（plugin-opts）', plugin),
  Hy2Opts: group('Hysteria2', {
    up_mbps: open('上行带宽（Mbps）'),
    down_mbps: open('下行带宽（Mbps）'),
    hop_ports: open('跳跃端口'),
    hop_interval: open('跳跃间隔（秒）'),
    obfs: open('混淆方式'),
    obfs_password: secret('混淆密码'),
    obfs_min_packet_size: open('最小混淆包（字节）'),
    obfs_max_packet_size: open('最大混淆包（字节）'),
    masquerade: group('伪装网站', {
      type: open('类型'),
      url: { name: '网址', shown: 'host' },
      rewrite_host: open('改写域名'),
      insecure: open('跳过证书验证'),
      dir: open('文件目录'),
      content: secret('返回内容'),
      status_code: open('状态码'),
    }),
  }),
};

/** The word alone looks like 空 and 未设置, so a lock has to stand before it. */
const hidden = '🔒已隐藏';
/** Of an address on the web, when the text is plainly one: its host and port, as they are written. */
const plainHost = (text: string): string | undefined => {
  const [, rest] = /^https?:\/\/(.*)$/s.exec(text) ?? [];
  const [host = ''] = rest?.split(/[/?#]/) ?? [];
  return /^(\[[0-9a-fA-F:.]+\]|[A-Za-z0-9_.-]+)(:[0-9]{1,5})?$/.test(host) ? host : undefined;
};
const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null;
/** A list or a group with nothing in it. */
const isEmpty = (value: unknown): boolean =>
  isObject(value) && (Array.isArray(value) ? value.length : Object.keys(value).length) === 0;
const of = (known: Names, name: string): Known | undefined => (Object.hasOwn(known, name) ? known[name] : undefined);

/** One value that holds no others. */
function single(value: unknown, known: Known): string {
  if (value === null) return '未设置';
  if (known.shown === 'host') {
    const host = typeof value === 'string' ? plainHost(value) : undefined;
    return host === undefined ? hidden : `${host}🔒其余已隐藏`;
  }
  // one value where others should be: nobody knows what it is
  if (known.inside) return hidden;
  if (value === '') return '空';
  if (typeof value === 'boolean') return value ? '是' : '否';
  return typeof value === 'string' ? value : JSON.stringify(value);
}

interface Lines {
  readonly lines: readonly string[];
  /** It has others below it, so it stands after those that have none. */
  readonly isGroup?: true;
}

function linesOf(name: string, value: unknown, known: Known | undefined): Lines {
  if (!known || known.shown === 'none') return { lines: [`${name}: ${hidden}`] };
  if (isEmpty(value)) return { lines: [`${name}: 空`] };
  if (!isObject(value)) return { lines: [`${name}: ${single(value, known)}`] };
  if (!Array.isArray(value)) return { lines: settingsIn(value, known.inside ?? {}, `${name} › `), isGroup: true };
  const items: readonly unknown[] = value;
  if (items.every((item) => !isObject(item) || isEmpty(item))) {
    return { lines: [`${name}: ${items.map((item) => (isEmpty(item) ? '空' : single(item, known))).join(' | ')}`] };
  }
  return { lines: items.flatMap((item, at) => linesOf(`${name} › 第 ${at + 1} 项`, item, known).lines), isGroup: true };
}

/** Values first, then those with others below them. In both, what is known in its usual order, then the rest as written. */
function settingsIn(settings: object, known: Names, above = ''): readonly string[] {
  const order = Object.keys(known);
  const placeOf = (raw: string): number => (order.includes(raw) ? order.indexOf(raw) : order.length);
  const all = Object.entries(settings)
    .toSorted(([a], [b]) => placeOf(a) - placeOf(b))
    .map(([raw, value]) =>
      linesOf(above + (of(known, raw)?.name ?? (raw === '' ? '没有名称' : raw)), value, of(known, raw)),
    );
  return [...all.filter(({ isGroup }) => !isGroup), ...all.filter(({ isGroup }) => isGroup)].flatMap(
    ({ lines }) => lines,
  );
}

function settingsOf(text: string): readonly string[] {
  if (text.trim() === '') return ['没有协议设置。'];
  let settings: unknown;
  try {
    settings = JSON.parse(text);
  } catch {
    return ['协议设置读不出来，格式有误。'];
  }
  if (Array.isArray(settings)) return ['协议设置读不出来，里面是一个列表，不是带名称的设置。'];
  if (!isObject(settings)) return ['协议设置读不出来，里面只有一个值，不是带名称的设置。'];
  return isEmpty(settings) ? ['没有协议设置。'] : settingsIn(settings, names);
}

/** What the settings have to show of every node, by its number, line by line. */
export async function settingsToSee(world: World): Promise<ReadonlyMap<string, readonly string[]>> {
  const { rows } = await sql<Readonly<Record<'id' | 'config' | 'ipv4' | 'ipv6', string>>>`
    SELECT CAST(id AS CHAR) id, custom_config config, ipv4, ipv6 FROM node`.execute(world.database.unit());
  return new Map(
    rows.map(({ id, config, ipv4, ipv6 }) => [
      id,
      [
        // the table has no word for "none": then the address of the machine itself stands there
        `解析到的 IPv4: ${ipv4 === '127.0.0.1' ? '没有' : ipv4}`,
        `解析到的 IPv6: ${ipv6 === '::1' ? '没有' : ipv6}`,
        ...settingsOf(config),
      ],
    ]),
  );
}

const linesOfLock = [...renderToStaticMarkup(createElement(Lock)).matchAll(/ d="([^"]+)"/g)].map(([, d]) => d).join();

/**
 * What is there, line by line: "REALITY › 公钥: …", the items of a list with a line between them, and a sentence. A lock
 * that is drawn is a 🔒, and any other drawing is a ⬚.
 */
export const settingsSeen = (page: Page): Promise<readonly string[]> =>
  openNode(page)
    .getByRole('tabpanel', { name: '设置' })
    .evaluate((part, lock) => {
      const textOf = (element: Element | null): string => {
        const copy = element?.cloneNode(true);
        if (!element || !(copy instanceof Element)) return '';
        const drawn = [...element.querySelectorAll('svg')].map((icon) => {
          const isSeen = icon.checkVisibility({ opacityProperty: true, visibilityProperty: true });
          const lines = [...icon.querySelectorAll('path')].map((path) => path.getAttribute('d')).join();
          return isSeen ? (lines === lock ? '🔒' : '⬚') : '';
        });
        for (const [at, icon] of copy.querySelectorAll('svg').entries()) icon.replaceWith(drawn[at] ?? '');
        return copy.textContent;
      };
      return [...part.querySelectorAll('dt, p')].flatMap((one) => {
        const value = one.nextElementSibling;
        if (one.localName === 'p') return textOf(one);
        // what holds others has no value of its own
        if (value?.querySelector('dl')) return [];
        const above: string[] = [];
        for (let holds = one.closest('dd'); holds; holds = holds.parentElement?.closest('dd') ?? null)
          above.unshift(textOf(holds.previousElementSibling));
        const items = [...(value?.querySelectorAll('li') ?? [])].map(textOf);
        const text = items.length > 0 ? items.join(' | ') : textOf(value);
        return `${[...above, textOf(one)].join(' › ')}: ${text}`;
      });
    }, linesOfLock);

/** The open node shows its settings as they are in the database, line by line. */
export async function expectSettings(page: Page, id: string, wanted: readonly string[] | undefined): Promise<void> {
  const compare = async () => {
    const seen = await settingsSeen(page);
    if (JSON.stringify(seen) === JSON.stringify(wanted)) return 'as in the database';
    const only = (lines: readonly string[] = [], others: readonly string[] = []) =>
      lines.filter((line, at) => line !== others[at]).slice(0, 3);
    return { seen: only(seen, wanted), wanted: only(wanted, seen) };
  };
  // there are many of them, and an answer takes some milliseconds
  const look = { message: `the settings of node ${id}`, intervals: [20, 20, 50, 100] };
  await expect.poll(compare, look).toBe('as in the database');
}
