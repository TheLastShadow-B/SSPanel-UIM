// Written by `panel db types` from the baseline and the migrations. Do not edit.
// To renew it: v2/bin/panel db types && cp v2/.out/database/tables.ts v2/packages/db/src/schema/tables.ts
import type { DateText, DateTimeText, Decimal, HasDefault, Int64, Nullable } from './column-types.ts';

export interface AnnouncementTable {
  /** bigint(20) unsigned: 公告ID */
  id: HasDefault<Int64>;
  /** tinyint(1) unsigned: 公告状态 */
  status: HasDefault<number>;
  /** tinyint(3) unsigned: 公告排序 */
  sort: HasDefault<number>;
  /** datetime: 公告日期 */
  date: HasDefault<DateTimeText>;
  /** longtext: 公告内容 */
  content: HasDefault<string>;
}

export interface AppProfileTable {
  /** varchar(16): 订阅格式:clash 或 stash */
  format: string;
  /** mediumtext: 节点之前的配置 */
  config: string;
  /** mediumtext: 加入全部节点的分组 */
  group_indexes: string;
  /** mediumtext: 分组与规则 */
  group_config: string;
}

export interface ConfigTable {
  /** bigint(20) unsigned: 配置ID */
  id: HasDefault<Int64>;
  /** varchar(255): 配置项 */
  item: HasDefault<string>;
  /** varchar(2048): 配置值 */
  value: HasDefault<string>;
  /** varchar(16): 配置类别 */
  class: HasDefault<string>;
  /** tinyint(1) unsigned: 是否为公共参数 */
  is_public: HasDefault<number>;
  /** varchar(16): 配置值类型 */
  type: HasDefault<string>;
  /** varchar(2048): 默认值 */
  default: HasDefault<string>;
  /** varchar(255): 备注 */
  mark: HasDefault<string>;
}

export interface DetectBanLogTable {
  /** bigint(20) unsigned: 封禁记录ID */
  id: HasDefault<Int64>;
  /** bigint(20) unsigned: 用户ID */
  user_id: HasDefault<Int64>;
  /** int(11) unsigned: 本次违规次数 */
  detect_number: HasDefault<number>;
  /** int(11) unsigned: 本次封禁时长 */
  ban_time: HasDefault<number>;
  /** int(11) unsigned: 统计开始时间 */
  start_time: HasDefault<number>;
  /** int(11) unsigned: 统计结束时间 */
  end_time: HasDefault<number>;
  /** int(11) unsigned: 累计违规次数 */
  all_detect_number: HasDefault<number>;
}

export interface DetectListTable {
  /** bigint(20) unsigned: 审计规则ID */
  id: HasDefault<Int64>;
  /** varchar(255): 规则名称 */
  name: HasDefault<string>;
  /** varchar(255): 规则名称 */
  text: HasDefault<string>;
  /** varchar(255): 正则表达式 */
  regex: HasDefault<string>;
  /** tinyint(1) unsigned: 规则类型 */
  type: HasDefault<number>;
}

export interface DetectLogTable {
  /** bigint(20) unsigned: 记录ID */
  id: HasDefault<Int64>;
  /** bigint(20) unsigned: 用户ID */
  user_id: HasDefault<Int64>;
  /** bigint(20) unsigned: 规则ID */
  list_id: HasDefault<Int64>;
  /** int(11) unsigned: 触发时间 */
  datetime: HasDefault<number>;
  /** bigint(20) unsigned: 节点ID */
  node_id: HasDefault<Int64>;
  /** tinyint(1) unsigned: 状态 */
  status: HasDefault<number>;
}

export interface DocsTable {
  /** bigint(20) unsigned: 文档ID */
  id: HasDefault<Int64>;
  /** tinyint(1) unsigned: 文档状态 */
  status: HasDefault<number>;
  /** tinyint(3) unsigned: 文档排序 */
  sort: HasDefault<number>;
  /** datetime: 文档日期 */
  date: HasDefault<DateTimeText>;
  /** varchar(255): 文档标题 */
  title: HasDefault<string>;
  /** longtext: 文档内容 */
  content: HasDefault<string>;
}

export interface EmailQueueTable {
  /** bigint(20) unsigned: 记录ID */
  id: HasDefault<Int64>;
  /** varchar(255): 收件人邮箱 */
  to_email: HasDefault<string>;
  /** varchar(255): 邮件标题 */
  subject: HasDefault<string>;
  /** varchar(255): 邮件模板 */
  template: HasDefault<string>;
  /** longtext: 模板参数 */
  array: HasDefault<string>;
  /** int(11) unsigned: 添加时间 */
  time: HasDefault<number>;
}

export interface GiftCardTable {
  /** bigint(20) unsigned: 礼品卡ID */
  id: HasDefault<Int64>;
  /** text: 卡号 */
  card: HasDefault<string>;
  /** int(11) unsigned: 余额 */
  balance: HasDefault<number>;
  /** int(11) unsigned: 创建时间 */
  create_time: HasDefault<number>;
  /** tinyint(1) unsigned: 使用状态 */
  status: HasDefault<number>;
  /** int(11) unsigned: 使用时间 */
  use_time: HasDefault<number>;
  /** bigint(20) unsigned: 使用用户 */
  use_user: HasDefault<Int64>;
}

export interface HealthFaultTable {
  /** bigint(20) unsigned */
  id: HasDefault<Int64>;
  /** enum('node','entry','china','watcher','page','panel'): Where it is; docs/health.md says what each one means */
  place: 'node' | 'entry' | 'china' | 'watcher' | 'page' | 'panel';
  /** varchar(270): What it is about, such as node:7, entry:192.0.2.1, watcher:2, watchers:china, page:1 or panel */
  subject: string;
  /** varchar(255): The name of the node or watcher when it began, because it may be gone; empty for the others */
  subject_name: HasDefault<string>;
  /** varchar(290): Place and subject while it is open, and NULL afterwards: so there is never more than one open fault of the same name */
  open_name: Nullable<string>;
  /** tinyint(1) unsigned: It comes and goes, and is over only after a quiet hour */
  unstable: HasDefault<number>;
  /** text: More about where it is, as JSON */
  detail: string;
  /** int(10) unsigned: The first thing that failed */
  began_at: number;
  /** int(10) unsigned: When it was certain */
  opened_at: number;
  /** bigint(20) unsigned: The first good round after the last bad one, and NULL while there is none */
  good_news: Nullable<Int64>;
  /** int(10) unsigned: Since when it has been good */
  good_at: Nullable<number>;
  /** int(10) unsigned: NULL while it is open */
  ended_at: Nullable<number>;
  /** enum('over','hidden','deleted','not_tested','not_watched','taken_in'): over: it works again. hidden and deleted: what it was about is not there any more. not_tested: nobody uses this entry any more. not_watched: nobody who saw it tests it any more. taken_in: another fault explains it */
  end_reason: Nullable<'over' | 'hidden' | 'deleted' | 'not_tested' | 'not_watched' | 'taken_in'>;
  /** bigint(20) unsigned: The fault that explains it */
  taken_in_by: Nullable<Int64>;
  /** bigint(20) unsigned: The message by which the operator heard of it first; NULL when nobody was told. The message is removed after some weeks */
  message_id: Nullable<Int64>;
  /** int(10) unsigned: The last reminder */
  reminded_at: Nullable<number>;
  /** tinyint(1) unsigned: Whether the operator has heard of the end; NULL when there is none, or nobody is to hear of it */
  end_told: Nullable<number>;
}

export interface HealthFaultNodeTable {
  /** bigint(20) unsigned */
  fault_id: Int64;
  /** bigint(20) unsigned: The node; it may be gone */
  node_id: Int64;
  /** varchar(255): Its name at that time */
  node_name: string;
}

export interface HealthHeldTable {
  /** bigint(20) unsigned: The node; it may be gone */
  node_id: Int64;
  /** int(10) unsigned: For how long that was so, altogether. After a round of the watchers nobody waits any more */
  seconds: number;
  /** int(10) unsigned: When it failed first in this trouble. That is when its fault began, if it becomes one */
  began_at: number;
  /** int(10) unsigned: When it was so last. The row goes when the trouble is over, or is a fault that is open */
  held_at: number;
}

export interface HealthMessageTable {
  /** bigint(20) unsigned */
  id: HasDefault<Int64>;
  /** enum('begin','end','reminder') */
  kind: 'begin' | 'end' | 'reminder';
  /** text: Plain text, never markup: the names in it are data */
  body: string;
  /** bigint(20) unsigned: The message that this one answers */
  reply_to: Nullable<Int64>;
  /** int(10) unsigned */
  created_at: number;
  /** int(10) unsigned: How often it was refused for a reason of its own, or its answer was lost */
  failures: HasDefault<number>;
  /** int(10) unsigned: When that was last */
  tried_at: Nullable<number>;
  /** int(10) unsigned: It is not tried again for so many seconds after that */
  wait_s: HasDefault<number>;
  /** int(10) unsigned: Since when its answer has been lost each time, so that nobody knows whether Telegram has it. NULL when that is not so */
  doubt_since: Nullable<number>;
  /** varchar(32): When it was last due sooner because Telegram answered again: three times at most, with commas between them */
  hurried_at: HasDefault<string>;
  /** int(10) unsigned: NULL while it waits. Also set when its end was sent first, because then nobody needs it any more */
  sent_at: Nullable<number>;
  /** bigint(20): The number that Telegram gave it; NULL when it is not known to have arrived */
  telegram_id: Nullable<Int64>;
}

export interface HealthMuteTable {
  /** bigint(20) unsigned */
  id: HasDefault<Int64>;
  /** varchar(270): As in health_fault */
  subject: string;
  /** int(10) unsigned */
  begins_at: number;
  /** int(10) unsigned: At most 30 days after it begins */
  ends_at: number;
}

export interface HealthResultTable {
  /** int(10) unsigned */
  watcher_id: number;
  /** bigint(20) unsigned: The node; it may be gone */
  node_id: Int64;
  /** varchar(255): The address through which the node was tried, or its name when the name led to no address */
  entry: string;
  /** int(10) unsigned: When the round of the watchers began that it belongs to */
  round: number;
  /** int(10) unsigned: The last attempt */
  tested_at: number;
  /** enum('nothing','name','connection','sign_in','page'): How far the last attempt got: the name was found, the connection was open, the node let the customer in, a page came */
  reached: 'nothing' | 'name' | 'connection' | 'sign_in' | 'page';
  /** tinyint(1) unsigned: Whether the first of the two pages came; NULL when it was not tried */
  page_1: Nullable<number>;
  /** tinyint(1) unsigned: The same for the second one */
  page_2: Nullable<number>;
  /** int(10) unsigned: How long the last attempt took, when it worked */
  took_ms: Nullable<number>;
  /** int(10) unsigned: How many attempts in a row have failed; 0 when the last one worked */
  failures: number;
  /** int(10) unsigned: The first of the attempts in a row that failed, or that worked */
  since: number;
}

export interface HealthRoundTable {
  /** tinyint(3) unsigned */
  id: number;
  /** int(10) unsigned: The last round of the worker; 0 when there was none */
  round_at: HasDefault<number>;
  /** int(10) unsigned: Since when its rounds follow each other without a gap */
  since: HasDefault<number>;
  /** int(10) unsigned: Since when nodes check in again after all were silent; 0 while they are */
  nodes_since: HasDefault<number>;
  /** int(10) unsigned: Since when nobody who falls silent would be noticed, because the rounds are too far apart; 0 when they are not */
  deaf_since: HasDefault<number>;
}

export interface HealthSenderTable {
  /** varchar(16): telegram; others may follow */
  way: string;
  /** int(10) unsigned: How often in a row it has failed */
  failures: HasDefault<number>;
  /** int(10) unsigned: The first of these failures */
  failing_since: Nullable<number>;
  /** int(10) unsigned: The last of them */
  tried_at: Nullable<number>;
  /** int(10) unsigned: Nothing is sent this way for so many seconds after that */
  wait_s: HasDefault<number>;
}

export interface HealthWatcherTable {
  /** int(10) unsigned */
  id: HasDefault<number>;
  /** varchar(64): What the operator calls the place where it runs */
  name: string;
  /** tinyint(1) unsigned: Whether it tests the way from China */
  in_china: number;
  /** int(10) unsigned: Since when it is switched off: it is not expected to say anything then, and what it says does not count. NULL when it never was */
  off_from: Nullable<number>;
  /** int(10) unsigned: Until when, at most 30 days after that. To switch it on again earlier, set it to the present, and not to NULL */
  off_until: Nullable<number>;
  /** char(64): SHA-256 of its key; the key itself is stored nowhere */
  key_hash: string;
  /** int(10) unsigned: When it last said anything; 0 when it never did */
  heard_at: HasDefault<number>;
  /** int(10) unsigned: Since when it speaks without falling silent; 0 while it is silent or switched off. Only the worker writes it */
  awake_since: HasDefault<number>;
}

export interface HourlyUsageTable {
  /** bigint(20) unsigned: 记录ID */
  id: HasDefault<Int64>;
  /** bigint(20) unsigned: 用户ID */
  user_id: HasDefault<Int64>;
  /** date: 记录日期 */
  date: HasDefault<DateText>;
  /** longtext: 流量用量 */
  usage: HasDefault<string>;
}

export interface InvoiceTable {
  /** bigint(20) unsigned: 账单ID */
  id: HasDefault<Int64>;
  /** varchar(255): 类型 */
  type: HasDefault<string>;
  /** bigint(20) unsigned: 归属用户ID */
  user_id: HasDefault<Int64>;
  /** bigint(20) unsigned: 订单ID */
  order_id: HasDefault<Int64>;
  /** longtext: 账单内容 */
  content: HasDefault<string>;
  /** decimal(12,2) unsigned: 账单金额 */
  price: HasDefault<Decimal>;
  /** varchar(255): 账单状态 */
  status: HasDefault<string>;
  /** int(11) unsigned: 创建时间 */
  create_time: HasDefault<number>;
  /** int(11) unsigned: 更新时间 */
  update_time: HasDefault<number>;
  /** int(11) unsigned: 支付时间 */
  pay_time: HasDefault<number>;
  /** varchar(16) */
  billing_provider: HasDefault<string>;
}

export interface LinkTable {
  /** bigint(20) unsigned: 记录ID */
  id: HasDefault<Int64>;
  /** varchar(255): 订阅token */
  token: HasDefault<string>;
  /** bigint(20) unsigned: 用户ID */
  userid: HasDefault<Int64>;
}

export interface LoginIpTable {
  /** bigint(20) unsigned: 记录ID */
  id: HasDefault<Int64>;
  /** bigint(20) unsigned: 用户ID */
  userid: HasDefault<Int64>;
  /** varchar(255): 登录IP */
  ip: HasDefault<string>;
  /** int(11) unsigned: 登录时间 */
  datetime: HasDefault<number>;
  /** tinyint(1) unsigned: 登录类型 */
  type: HasDefault<number>;
}

export interface MfaDevicesTable {
  /** bigint(20) unsigned */
  id: HasDefault<Int64>;
  /** int(11) unsigned: 用户ID */
  userid: number;
  /** text: 密钥内容 */
  body: string;
  /** varchar(255): 设备名称 */
  name: Nullable<string>;
  /** varchar(255): 设备ID */
  rawid: Nullable<string>;
  /** datetime: 创建时间 */
  created_at: DateTimeText;
  /** datetime: 上次使用时间 */
  used_at: Nullable<DateTimeText>;
  /** varchar(50): 设备类型 */
  type: Nullable<string>;
}

export interface NodeTable {
  /** bigint(20) unsigned: 节点ID */
  id: HasDefault<Int64>;
  /** varchar(255): 节点名称 */
  name: HasDefault<string>;
  /** tinyint(1) unsigned: 节点显示 */
  type: HasDefault<number>;
  /** varchar(255): 节点地址 */
  server: HasDefault<string>;
  /** longtext: 自定义配置 */
  custom_config: HasDefault<string>;
  /** tinyint(2) unsigned: 节点类型 */
  sort: HasDefault<number>;
  /** decimal(5,2) unsigned: 流量倍率 */
  traffic_rate: HasDefault<Decimal>;
  /** tinyint(1) unsigned: 是否启用动态流量倍率 */
  is_dynamic_rate: HasDefault<number>;
  /** tinyint(1) unsigned: 动态流量倍率计算方式 */
  dynamic_rate_type: HasDefault<number>;
  /** longtext: 动态流量倍率配置 */
  dynamic_rate_config: HasDefault<string>;
  /** smallint(5) unsigned: 节点等级 */
  node_class: HasDefault<number>;
  /** smallint(6) unsigned: 节点限速 */
  node_speedlimit: HasDefault<number>;
  /** bigint(20) unsigned: 节点流量 */
  node_bandwidth: HasDefault<Int64>;
  /** bigint(20) unsigned: 节点流量限制 */
  node_bandwidth_limit: HasDefault<Int64>;
  /** tinyint(2) unsigned: 流量重置日 */
  bandwidthlimit_resetday: HasDefault<number>;
  /** int(11) unsigned: 节点心跳 */
  node_heartbeat: HasDefault<number>;
  /** int(11) unsigned: 节点在线用户 */
  online_user: HasDefault<number>;
  /** inet4: IPv4地址 */
  ipv4: HasDefault<string>;
  /** inet6: IPv6地址 */
  ipv6: HasDefault<string>;
  /** smallint(5) unsigned: 节点群组 */
  node_group: HasDefault<number>;
  /** tinyint(1): 在线状态 */
  online: HasDefault<number>;
  /** tinyint(1) unsigned: 是否被GFW封锁 */
  gfw_block: HasDefault<number>;
  /** varchar(255): 后端连接密码 */
  password: HasDefault<string>;
  /** varchar(2): 国家/地区代码，空值按名称识别 */
  country: HasDefault<string>;
}

export interface NodeReportTable {
  /** bigint(20) unsigned: The node; it may be gone */
  node_id: Int64;
  /** varchar(16): traffic or detectlog, as in the address */
  kind: string;
  /** char(64): SHA-256 of the bytes that the node sent */
  body_hash: string;
  /** int(11) unsigned: Unix time at which it arrived for the first time */
  arrived_at: number;
}

export interface OnlineLogTable {
  /** bigint(20) unsigned: 记录ID */
  id: HasDefault<Int64>;
  /** bigint(20) unsigned: 用户ID */
  user_id: Int64;
  /** inet6: IP地址 */
  ip: string;
  /** int(11) unsigned: 节点ID */
  node_id: number;
  /** int(11) unsigned: 首次在线时间 */
  first_time: number;
  /** int(11) unsigned: 最后在线时间 */
  last_time: number;
}

export interface OrderTable {
  /** bigint(20) unsigned: 订单ID */
  id: HasDefault<Int64>;
  /** bigint(20) unsigned: 提交用户 */
  user_id: HasDefault<Int64>;
  /** bigint(20) unsigned: 商品ID */
  product_id: HasDefault<Int64>;
  /** varchar(255): 商品类型 */
  product_type: HasDefault<string>;
  /** varchar(255): 商品名称 */
  product_name: HasDefault<string>;
  /** longtext: 商品内容 */
  product_content: HasDefault<string>;
  /** int(10) unsigned */
  subscription_id: Nullable<number>;
  /** varchar(255): 订单优惠码 */
  coupon: HasDefault<string>;
  /** decimal(12,2) unsigned: 订单金额 */
  price: HasDefault<Decimal>;
  /** varchar(255): 订单状态 */
  status: HasDefault<string>;
  /** int(11) unsigned: 创建时间 */
  create_time: HasDefault<number>;
  /** int(11) unsigned: 更新时间 */
  update_time: HasDefault<number>;
  /** varchar(16) */
  billing_provider: HasDefault<string>;
}

export interface PaybackTable {
  /** bigint(20) unsigned: 记录ID */
  id: HasDefault<Int64>;
  /** decimal(12,2) unsigned: 总金额 */
  total: HasDefault<Decimal>;
  /** bigint(20) unsigned: 用户ID */
  userid: HasDefault<Int64>;
  /** bigint(20) unsigned: 推荐人ID */
  ref_by: HasDefault<Int64>;
  /** decimal(12,2) unsigned: 推荐人获得金额 */
  ref_get: HasDefault<Decimal>;
  /** bigint(20) unsigned: 账单ID */
  invoice_id: HasDefault<Int64>;
  /** int(11) unsigned: 创建时间 */
  datetime: HasDefault<number>;
}

export interface PaylistTable {
  /** bigint(20) unsigned: 记录ID */
  id: HasDefault<Int64>;
  /** bigint(20) unsigned: 用户ID */
  userid: HasDefault<Int64>;
  /** decimal(12,2): 总金额 */
  total: HasDefault<Decimal>;
  /** tinyint(1) unsigned: 状态 */
  status: HasDefault<number>;
  /** bigint(20) unsigned: 账单ID */
  invoice_id: HasDefault<Int64>;
  /** varchar(255): 网关识别码 */
  tradeno: HasDefault<string>;
  /** varchar(255): 支付网关 */
  gateway: HasDefault<string>;
  /** int(11) unsigned: 创建时间 */
  datetime: HasDefault<number>;
}

export interface ProductTable {
  /** bigint(20) unsigned: 商品ID */
  id: HasDefault<Int64>;
  /** varchar(255): 类型 */
  type: HasDefault<string>;
  /** varchar(255): 名称 */
  name: HasDefault<string>;
  /** decimal(12,2) unsigned: 售价 */
  price: HasDefault<Decimal>;
  /** longtext: 内容 */
  content: HasDefault<string>;
  /** longtext: 购买限制 */
  limit: HasDefault<string>;
  /** tinyint(1) unsigned: 销售状态 */
  status: HasDefault<number>;
  /** int(11) unsigned: 创建时间 */
  create_time: HasDefault<number>;
  /** int(11) unsigned: 更新时间 */
  update_time: HasDefault<number>;
  /** int(11) unsigned: 累计销售数 */
  sale_count: HasDefault<number>;
  /** int(11): 库存 */
  stock: HasDefault<number>;
}

export interface SessionTable {
  /** bigint(20) unsigned */
  id: HasDefault<Int64>;
  /** char(64): SHA-256 of the token in the cookie; the token itself is stored nowhere */
  token_hash: string;
  /** bigint(20) unsigned: The account; it may be gone, and the session is then none */
  user_id: Int64;
  /** char(64): Keyed hash of the password hash and the email address at the sign-in; it fits no longer when one of them changes */
  account_fingerprint: string;
  /** int(11) unsigned: Unix time of the sign-in */
  began_at: number;
  /** int(11) unsigned: Unix time of the last use, written once a minute at most */
  used_at: number;
  /** int(11) unsigned: Unix time at which it ends unless it is used before */
  ends_at: number;
  /** tinyint(1) unsigned: Whether it outlives the browser: it then ends some days after the sign-in, used or not */
  remembered: number;
  /** varchar(45): Network address at the sign-in */
  address: string;
  /** text: The name that the browser gave itself at the sign-in (User-Agent) */
  browser: string;
}

export interface StripeEventTable {
  /** bigint(20) unsigned */
  id: HasDefault<Int64>;
  /** varchar(64) */
  event_id: string;
  /** varchar(64) */
  type: string;
  /** datetime */
  created_at: DateTimeText;
}

export interface SubscribeLogTable {
  /** bigint(20) unsigned: 记录ID */
  id: HasDefault<Int64>;
  /** bigint(20) unsigned: 用户ID */
  user_id: HasDefault<Int64>;
  /** varchar(255): 获取的订阅类型 */
  type: HasDefault<string>;
  /** varchar(255): 请求IP */
  request_ip: HasDefault<string>;
  /** int(11) unsigned: 请求时间 */
  request_time: HasDefault<number>;
  /** varchar(1024): 请求UA */
  request_user_agent: HasDefault<string>;
}

export interface SubscriptionTable {
  /** int(10) unsigned */
  id: HasDefault<number>;
  /** int(10) unsigned */
  user_id: number;
  /** int(10) unsigned */
  product_id: number;
  /** longtext */
  product_content: string;
  /** enum('month','quarter','year') */
  billing_cycle: 'month' | 'quarter' | 'year';
  /** decimal(12,2) */
  renewal_price: Decimal;
  /** date */
  start_date: DateText;
  /** date */
  end_date: DateText;
  /** tinyint(3) unsigned */
  reset_day: number;
  /** date */
  last_reset_date: DateText;
  /** enum('active','pending_renewal','expired','cancelled') */
  status: HasDefault<'active' | 'pending_renewal' | 'expired' | 'cancelled'>;
  /** datetime */
  created_at: DateTimeText;
  /** datetime */
  updated_at: DateTimeText;
  /** varchar(16) */
  billing_provider: HasDefault<string>;
  /** tinyint(1) */
  auto_renew: HasDefault<number>;
  /** varchar(64) */
  stripe_subscription_id: Nullable<string>;
  /** varchar(24) */
  stripe_status: Nullable<string>;
  /** datetime */
  grace_until: Nullable<DateTimeText>;
  /** varchar(512) */
  hosted_invoice_url: Nullable<string>;
  /** bigint(20) */
  stripe_amount: Nullable<Int64>;
  /** varchar(8) */
  stripe_currency: Nullable<string>;
  /** varchar(64) */
  last_paid_stripe_invoice_id: Nullable<string>;
}

export interface SyslogTable {
  /** bigint(20) unsigned: 记录ID */
  id: HasDefault<Int64>;
  /** bigint(20) unsigned: 触发用户 */
  user_id: HasDefault<Int64>;
  /** varchar(255): 触发IP */
  ip: HasDefault<string>;
  /** varchar(1024): 日志内容 */
  message: HasDefault<string>;
  /** tinyint(3) unsigned: 日志等级 */
  level: HasDefault<number>;
  /** longtext: 日志内容 */
  context: HasDefault<string>;
  /** varchar(255): 日志类别 */
  channel: HasDefault<string>;
  /** int(11) unsigned: 记录时间 */
  datetime: HasDefault<number>;
}

export interface TcpProbeTable {
  /** int(10) unsigned */
  node_id: number;
  /** tinyint(1) */
  enabled: HasDefault<number>;
  /** int(10) unsigned */
  threshold_ms: HasDefault<number>;
  /** int(10) unsigned */
  group_id: HasDefault<number>;
}

export interface TcpProbeGroupTable {
  /** int(10) unsigned */
  id: HasDefault<number>;
  /** varchar(40) */
  name: string;
  /** varchar(255) */
  url: HasDefault<string>;
  /** int(10) unsigned */
  interval_minutes: HasDefault<number>;
  /** int(10) unsigned */
  last_attempt: HasDefault<number>;
  /** int(10) unsigned */
  last_success: HasDefault<number>;
  /** int(10) unsigned */
  next_sync_at: HasDefault<number>;
  /** varchar(255) */
  last_message: HasDefault<string>;
  /** varchar(8) */
  last_status: HasDefault<string>;
  /** varchar(64) */
  lock_token: Nullable<string>;
  /** int(10) unsigned */
  lock_until: HasDefault<number>;
}

export interface TcpProbeRoundTable {
  /** bigint(20) unsigned */
  id: HasDefault<Int64>;
  /** int(10) unsigned */
  node_id: number;
  /** int(10) unsigned */
  minute: number;
  /** int(10) unsigned */
  measured_at: number;
  /** varchar(64) */
  config_hash: string;
  /** longtext */
  results: string;
  /** text */
  states: string;
}

export interface TcpProbeSourceTable {
  /** int(10) unsigned */
  id: number;
  /** tinyint(1) */
  enabled: HasDefault<number>;
  /** text */
  cities: string;
  /** int(10) unsigned */
  interval_hours: HasDefault<number>;
  /** int(10) unsigned */
  last_attempt: HasDefault<number>;
  /** int(10) unsigned */
  last_success: HasDefault<number>;
  /** int(10) unsigned */
  next_sync_at: HasDefault<number>;
  /** varchar(255) */
  last_message: HasDefault<string>;
  /** varchar(64) */
  lock_token: Nullable<string>;
  /** int(10) unsigned */
  lock_until: HasDefault<number>;
  /** varchar(8) */
  last_status: HasDefault<string>;
}

export interface TcpProbeTargetTable {
  /** int(10) unsigned */
  id: HasDefault<number>;
  /** varchar(16) */
  carrier: string;
  /** varchar(80) */
  label: string;
  /** varchar(45) */
  ip: string;
  /** int(10) unsigned */
  port: number;
  /** varchar(16) */
  source: HasDefault<string>;
  /** varchar(80) */
  source_key: Nullable<string>;
  /** varchar(64) */
  source_host_id: Nullable<string>;
  /** int(10) unsigned */
  group_id: HasDefault<number>;
}

export interface TicketTable {
  /** bigint(20) unsigned: 工单ID */
  id: HasDefault<Int64>;
  /** varchar(255): 工单标题 */
  title: HasDefault<string>;
  /** longtext: 工单内容 */
  content: HasDefault<string>;
  /** bigint(20) unsigned: 用户ID */
  userid: HasDefault<Int64>;
  /** varchar(255): 工单状态 */
  status: HasDefault<string>;
  /** varchar(255): 工单类型 */
  type: HasDefault<string>;
  /** int(11) unsigned: 创建时间 */
  datetime: HasDefault<number>;
}

export interface UserTable {
  /** bigint(20) unsigned: 用户ID */
  id: HasDefault<Int64>;
  /** varchar(255): 用户名 */
  user_name: HasDefault<string>;
  /** varchar(255): Email */
  email: string;
  /** varchar(255): 登录密码 */
  pass: string;
  /** varchar(255): 节点密码 */
  passwd: string;
  /** uuid: UUID */
  uuid: string;
  /** bigint(20) unsigned: 账户当前上传流量 */
  u: HasDefault<Int64>;
  /** bigint(20) unsigned: 账户当前下载流量 */
  d: HasDefault<Int64>;
  /** bigint(20) unsigned: 账户今日所用流量 */
  transfer_today: HasDefault<Int64>;
  /** bigint(20) unsigned: 账户累计使用流量 */
  transfer_total: HasDefault<Int64>;
  /** bigint(20) unsigned: 账户当前可用流量 */
  transfer_enable: HasDefault<Int64>;
  /** smallint(6) unsigned: 端口 */
  port: number;
  /** datetime: 最后一次被封禁的时间 */
  last_detect_ban_time: HasDefault<DateTimeText>;
  /** int(11) unsigned: 累计违规次数 */
  all_detect_number: HasDefault<number>;
  /** int(11) unsigned: 最后使用时间 */
  last_use_time: HasDefault<number>;
  /** int(11) unsigned: 最后签到时间 */
  last_check_in_time: Nullable<number>;
  /** int(11) unsigned: 最后登录时间 */
  last_login_time: Nullable<number>;
  /** datetime: 注册时间 */
  reg_date: HasDefault<DateTimeText>;
  /** decimal(12,2): 账户余额 */
  money: HasDefault<Decimal>;
  /** bigint(20) unsigned: 邀请人ID */
  ref_by: HasDefault<Int64>;
  /** varchar(255): Shadowsocks加密方式 */
  method: HasDefault<string>;
  /** varchar(255): 注册IP */
  reg_ip: HasDefault<string>;
  /** smallint(6) unsigned: 用户限速 */
  node_speedlimit: HasDefault<number>;
  /** smallint(6) unsigned: 同时可连接IP数 */
  node_iplimit: HasDefault<number>;
  /** tinyint(1) unsigned: 是否管理员 */
  is_admin: HasDefault<number>;
  /** tinyint(3) unsigned: 联系方式类型 */
  im_type: HasDefault<number>;
  /** varchar(255): 联系方式 */
  im_value: HasDefault<string>;
  /** tinyint(3) unsigned: 偏好的联系方式 */
  contact_method: HasDefault<number>;
  /** tinyint(1) unsigned: 每日报告开关 */
  daily_mail_enable: HasDefault<number>;
  /** smallint(5) unsigned: 等级 */
  class: HasDefault<number>;
  /** datetime: 等级过期时间 */
  class_expire: HasDefault<DateTimeText>;
  /** varchar(255): 网站主题 */
  theme: HasDefault<string>;
  /** text: 备注 */
  remark: HasDefault<string>;
  /** smallint(6) unsigned: 节点分组 */
  node_group: HasDefault<number>;
  /** tinyint(1) unsigned: 是否封禁 */
  is_banned: HasDefault<number>;
  /** varchar(255): 封禁理由 */
  banned_reason: HasDefault<string>;
  /** tinyint(1) unsigned: 是否处于账户异常状态 */
  is_shadow_banned: HasDefault<number>;
  /** tinyint(1) unsigned: 过期提醒 */
  expire_notified: HasDefault<number>;
  /** tinyint(1) unsigned: 流量提醒 */
  traffic_notified: HasDefault<number>;
  /** smallint(6) unsigned: 自动重置流量日 */
  auto_reset_day: HasDefault<number>;
  /** decimal(12,2) unsigned: 自动重置流量 */
  auto_reset_bandwidth: HasDefault<Decimal>;
  /** varchar(255): API Token */
  api_token: HasDefault<string>;
  /** tinyint(1) unsigned: 是否启用暗黑模式 */
  is_dark_mode: HasDefault<number>;
  /** tinyint(1) unsigned: 是否处于闲置状态 */
  is_inactive: HasDefault<number>;
  /** varchar(16): 显示语言 */
  locale: HasDefault<string>;
  /** varchar(64) */
  stripe_customer_id: Nullable<string>;
  /** tinyint(3) unsigned */
  entry_group: HasDefault<number>;
}

export interface UserCouponTable {
  /** bigint(20) unsigned: 优惠码ID */
  id: HasDefault<Int64>;
  /** varchar(255): 优惠码 */
  code: HasDefault<string>;
  /** longtext: 优惠码内容 */
  content: HasDefault<string>;
  /** longtext: 优惠码限制 */
  limit: HasDefault<string>;
  /** int(11) unsigned: 累计使用次数 */
  use_count: HasDefault<number>;
  /** int(11) unsigned: 创建时间 */
  create_time: HasDefault<number>;
  /** int(11) unsigned: 过期时间 */
  expire_time: HasDefault<number>;
}

export interface UserInviteCodeTable {
  /** bigint(20) unsigned: 记录ID */
  id: HasDefault<Int64>;
  /** varchar(255): 邀请码 */
  code: HasDefault<string>;
  /** bigint(20) unsigned: 用户ID */
  user_id: HasDefault<Int64>;
}

export interface UserMoneyLogTable {
  /** bigint(20) unsigned: 记录ID */
  id: HasDefault<Int64>;
  /** bigint(20) unsigned: 用户ID */
  user_id: HasDefault<Int64>;
  /** decimal(12,2): 用户变动前账户余额 */
  before: HasDefault<Decimal>;
  /** decimal(12,2): 用户变动后账户余额 */
  after: HasDefault<Decimal>;
  /** decimal(12,2): 变动总额 */
  amount: HasDefault<Decimal>;
  /** text: 备注 */
  remark: HasDefault<string>;
  /** int(11) unsigned: 创建时间 */
  create_time: HasDefault<number>;
}

export interface Tables {
  announcement: AnnouncementTable;
  app_profile: AppProfileTable;
  config: ConfigTable;
  detect_ban_log: DetectBanLogTable;
  detect_list: DetectListTable;
  detect_log: DetectLogTable;
  docs: DocsTable;
  email_queue: EmailQueueTable;
  gift_card: GiftCardTable;
  health_fault: HealthFaultTable;
  health_fault_node: HealthFaultNodeTable;
  health_held: HealthHeldTable;
  health_message: HealthMessageTable;
  health_mute: HealthMuteTable;
  health_result: HealthResultTable;
  health_round: HealthRoundTable;
  health_sender: HealthSenderTable;
  health_watcher: HealthWatcherTable;
  hourly_usage: HourlyUsageTable;
  invoice: InvoiceTable;
  link: LinkTable;
  login_ip: LoginIpTable;
  mfa_devices: MfaDevicesTable;
  node: NodeTable;
  node_report: NodeReportTable;
  online_log: OnlineLogTable;
  order: OrderTable;
  payback: PaybackTable;
  paylist: PaylistTable;
  product: ProductTable;
  session: SessionTable;
  stripe_event: StripeEventTable;
  subscribe_log: SubscribeLogTable;
  subscription: SubscriptionTable;
  syslog: SyslogTable;
  tcp_probe: TcpProbeTable;
  tcp_probe_group: TcpProbeGroupTable;
  tcp_probe_round: TcpProbeRoundTable;
  tcp_probe_source: TcpProbeSourceTable;
  tcp_probe_target: TcpProbeTargetTable;
  ticket: TicketTable;
  user: UserTable;
  user_coupon: UserCouponTable;
  user_invite_code: UserInviteCodeTable;
  user_money_log: UserMoneyLogTable;
}
