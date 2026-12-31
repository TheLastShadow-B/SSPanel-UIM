import { secret } from './canaries.ts';
import { localTime, moment } from './moment.ts';
import { oddNames } from './names.ts';
import type { Random } from './random.ts';
import type { Row, Values } from './table.ts';

const gib = 1024n ** 3n;
const day = 86_400;
/** The largest whole number of PHP. */
const largest = '9223372036854775807';

/** An ordinary customer: level 1, group 1, paid for months ahead, a tenth of the traffic used. */
export const ordinaryCustomer = (id: number): Row<'user'> => ({
  id: String(id),
  user_name: `Customer ${id}`,
  email: `customer-${id}@example.com`,
  pass: secret.pass(id),
  passwd: secret.passwd(id),
  uuid: secret.uuid(id),
  u: String(2n * gib),
  d: String(8n * gib),
  transfer_today: String(gib),
  transfer_total: String(70n * gib),
  transfer_enable: String(100n * gib),
  port: String(10_000 + id),
  last_detect_ban_time: '1989-06-04 00:05:00',
  all_detect_number: '0',
  last_use_time: String(moment - 3600),
  last_check_in_time: '0',
  last_login_time: String(moment - 2 * day),
  reg_date: '2025-06-15 12:00:00',
  money: '10.00',
  ref_by: '0',
  method: 'aes-128-gcm',
  reg_ip: '192.0.2.200',
  node_speedlimit: '0',
  node_iplimit: '0',
  is_admin: '0',
  im_type: '0',
  im_value: '',
  contact_method: '1',
  daily_mail_enable: '0',
  class: '1',
  class_expire: '2026-06-30 23:59:59',
  theme: 'cafe',
  remark: '',
  node_group: '1',
  is_banned: '0',
  banned_reason: '',
  is_shadow_banned: '0',
  expire_notified: '0',
  traffic_notified: '0',
  auto_reset_day: '0',
  auto_reset_bandwidth: '0.00',
  api_token: secret.apiToken(id),
  is_dark_mode: '0',
  is_inactive: '0',
  locale: 'zh-CN',
  stripe_customer_id: null,
  entry_group: '0',
});

const expires = (seconds: number, zone?: 'UTC'): Values<'user'> => ({ class_expire: localTime(seconds, zone) });
const used = (u: bigint | string, d: bigint | string, of: bigint | string): Values<'user'> => ({
  u: String(u),
  d: String(d),
  transfer_enable: String(of),
});

/**
 * The customers that are in every dataset, by number. The note stands in the column `remark`, so the database
 * explains itself. A number is never used again for another customer: the recordings refer to it.
 */
const written: readonly (readonly [id: number, note: string, values?: Values<'user'>])[] = [
  [1, 'administrator', { is_admin: '1', class: '0', node_group: '0' }],
  [2, 'ordinary'],
  [3, 'ordinary, with a speed limit', { node_speedlimit: '100' }],
  [4, 'small numbers at their limit', { node_speedlimit: '65535', node_iplimit: '65535', port: '65535' }],
  [5, 'banned', { is_banned: '1', banned_reason: '滥用 "abuse"', last_detect_ban_time: '2026-02-28 10:00:00' }],
  [6, 'banned administrator', { is_admin: '1', is_banned: '1' }],
  [7, 'expired yesterday', expires(moment - day)],
  [8, 'expired administrator', { is_admin: '1', ...expires(moment - day) }],
  [9, 'expires this very second in Shanghai', expires(moment)],
  [10, 'expires a second later in Shanghai', expires(moment + 1)],
  [11, 'expires this very second in UTC', expires(moment, 'UTC')],
  [12, 'expires a second later in UTC', expires(moment + 1, 'UTC')],
  [13, 'out of traffic', used(60n * gib, 50n * gib, 100n * gib)],
  [14, 'exactly at the traffic', used(40n * gib, 60n * gib, 100n * gib)],
  [15, 'one byte left', used(40n * gib, 60n * gib - 1n, 100n * gib)],
  [16, 'no traffic allowed and none used', { ...used('0', '0', '0'), transfer_today: '0', transfer_total: '0' }],
  [17, 'administrator out of traffic', { is_admin: '1', ...used(60n * gib, 50n * gib, 100n * gib) }],
  [18, 'out of traffic, with a speed limit', { node_speedlimit: '50', ...used(60n * gib, 50n * gib, 100n * gib) }],
  [19, 'level 0', { class: '0' }],
  [20, 'level 2', { class: '2' }],
  [21, 'group 2', { node_group: '2' }],
  [22, 'group 0', { node_group: '0' }],
  [23, 'largest level and group', { class: '65535', node_group: '65535' }],
  [24, 'largest traffic, one byte left', used('4611686018427387903', '4611686018427387903', largest)],
  [25, 'upload and download together are more than PHP can hold', used(largest, '1', largest)],
  [26, 'allowed traffic is more than PHP can hold', used('1', '1', '18446744073709551615')],
  [27, 'more traffic than 14 digits', { ...used('123456789012345', '9007199254740993', largest) }],
  [28, 'empty node password, empty API key', { passwd: '', api_token: '' }],
  [29, 'node password of odd characters', { passwd: `canary-passwd-29 "/\\' 密码 <&> 🐰` }],
  [30, 'other method', { method: 'chacha20-ietf-poly1305', port: '0' }],
  [31, 'nothing in every column that can be empty', { last_check_in_time: null, last_login_time: null }],
  [32, 'a Stripe customer in debt', { stripe_customer_id: 'cus_made_up_32', money: '-12.34' }],
  [33, 'the most money', { money: '9999999999.99', auto_reset_day: '31', auto_reset_bandwidth: '9999999999.99' }],
  [34, 'the most debt', { money: '-9999999999.99', is_shadow_banned: '1' }],
  [35, 'inactive, with ten cents', { money: '0.10', is_inactive: '1', last_use_time: '0', last_login_time: '0' }],
  [36, 'entry group 1', { entry_group: '1' }],
  [37, 'entry group 2', { entry_group: '2' }],
  [38, 'entry group 255', { entry_group: '255' }],

  // devices: what is online stands in online.ts
  [41, 'one device allowed, one online', { node_iplimit: '1' }],
  [42, 'one device allowed, two online', { node_iplimit: '1' }],
  [43, 'two devices allowed, two online', { node_iplimit: '2' }],
  [44, 'two devices allowed, three online', { node_iplimit: '2' }],
  [45, 'one device allowed, two addresses of one IPv4 /24', { node_iplimit: '1' }],
  [46, 'one device allowed, two addresses of one IPv6 /64', { node_iplimit: '1' }],
  [47, 'one device allowed, addresses of two IPv6 /64', { node_iplimit: '1' }],
  [48, 'one device allowed, one IPv4 and one IPv6', { node_iplimit: '1' }],
  [49, 'one device allowed, the second seen exactly 90 seconds ago', { node_iplimit: '1' }],
  [50, 'one device allowed, the second seen 89 seconds ago', { node_iplimit: '1' }],
  [51, 'one device allowed, the same address on two nodes', { node_iplimit: '1' }],
  [52, 'one device allowed, the second seen in the future', { node_iplimit: '1' }],
  [53, 'administrator with more devices than allowed', { node_iplimit: '1', is_admin: '1' }],
  [54, 'one device allowed, the second is one of our own IPv4 addresses', { node_iplimit: '1' }],
  [55, 'one device allowed, the second is one of our own IPv6 addresses', { node_iplimit: '1' }],
  [
    56,
    'out of traffic, and more devices than allowed',
    { node_iplimit: '1', ...used(60n * gib, 50n * gib, 100n * gib) },
  ],
  [57, 'one device allowed, none online', { node_iplimit: '1' }],
  [58, 'no limit, five devices online'],

  // what was used today: usage.ts
  [61, 'usage of today is there'],
  [62, 'usage of yesterday is there'],
  [63, 'usage of today is an empty map'],
  [64, 'usage of today is a list that is too short'],
  [65, 'usage of today is a number'],
  [66, 'usage of today has a number with decimals'],
  [67, 'usage of today is there twice'],
];

/** Group 9: one device allowed, one online, and a second address of a kind that may or may not count. */
export const addressKinds: readonly string[] = [
  '::ffff:0.0.0.1',
  '::ffff:10.0.0.1',
  '::ffff:100.64.0.1',
  '::ffff:127.0.0.1',
  '::ffff:169.254.0.1',
  '::ffff:172.16.0.1',
  '::ffff:192.0.0.8',
  '::ffff:192.0.0.9',
  '::ffff:192.0.2.1',
  '::ffff:192.168.0.1',
  '::ffff:198.18.0.1',
  '::ffff:198.51.100.1',
  '::ffff:203.0.113.1',
  '::ffff:224.0.0.1',
  '::ffff:233.252.0.1',
  '::ffff:239.0.0.1',
  '::ffff:240.0.0.1',
  '::ffff:255.255.255.255',
  '::',
  '::1',
  '::192.0.2.1',
  '64:ff9b::192.0.2.1',
  '64:ff9b:1::1',
  '100::1',
  '2001::1',
  '2001:2::1',
  '2001:20::1',
  '2001:db8::1',
  '2002:c000:201::1',
  '3fff::1',
  '5f00::1',
  'fc00::1',
  'fd00::1',
  'fe80::1',
  'ff02::1',
  'ff0e::1',
];
export const firstOfAddressKinds = 201;
const byAddressKind = addressKinds.map(
  (address, index) =>
    [
      firstOfAddressKinds + index,
      `one device allowed, the second is ${address}`,
      { node_iplimit: '1', node_group: '9' },
    ] as const,
);

export const firstSeeded = 301;

/** Any customer: most are ordinary, and everything that can differ does so now and then. */
function seeded(id: number, random: Random): Row<'user'> {
  const enable = BigInt(random.pick([10, 50, 100, 200, 500, 1024])) * gib;
  const full = random.percent(10);
  const u = random.bytes() % (enable / 4n);
  const d = full ? enable - u + BigInt(random.whole(0, 1_000_000)) : random.bytes() % (enable / 2n);
  return {
    ...ordinaryCustomer(id),
    user_name: random.percent(20) ? random.pick(['小明', 'Zoë', '0012', 'false', '2025-12-31']) : `Customer ${id}`,
    u: String(u),
    d: String(d),
    transfer_today: String((u + d) / BigInt(random.whole(1, 30))),
    transfer_total: String((u + d) * BigInt(random.whole(1, 12))),
    transfer_enable: String(enable),
    port: String(random.whole(1024, 65_535)),
    money: `${random.whole(0, 999)}.${String(random.whole(0, 99)).padStart(2, '0')}`,
    ref_by: random.percent(20) ? String(random.whole(1, 38)) : '0',
    method: random.pick(['aes-128-gcm', 'aes-256-gcm', 'chacha20-ietf-poly1305']),
    node_speedlimit: random.percent(20) ? String(random.whole(1, 1000)) : '0',
    node_iplimit: random.percent(40) ? String(random.whole(1, 5)) : '0',
    is_admin: random.percent(1) ? '1' : '0',
    class: String(random.pick([0, 1, 1, 1, 1, 2, 3])),
    class_expire: localTime(moment + random.whole(-30, 330) * day + random.whole(0, day - 1)),
    node_group: String(random.pick([0, 1, 1, 1, 2, 3])),
    is_banned: random.percent(3) ? '1' : '0',
    entry_group: String(random.pick([0, 0, 0, 1, 2, 3])),
    remark: 'made from the seed',
  };
}

/** With every seed at least one customer from it is an administrator, whoever that is. `more` is for this choice alone. */
export function customers(random: Random, count: number, more: Random): readonly Row<'user'>[] {
  const byHand = [...written, ...byAddressKind].map(([id, note, values]) => ({
    ...ordinaryCustomer(id),
    // the odd names belong to somebody, one after the other
    ...(id <= oddNames.length && id > 1 && { user_name: oddNames[id - 2] ?? '' }),
    ...values,
    remark: note,
  }));
  const administrator = more.whole(0, count - 1);
  const fromSeed = Array.from({ length: count }, (_, index) => ({
    ...seeded(firstSeeded + index, random),
    ...(index === administrator && { is_admin: '1' }),
  }));
  return [...byHand, ...fromSeed];
}
