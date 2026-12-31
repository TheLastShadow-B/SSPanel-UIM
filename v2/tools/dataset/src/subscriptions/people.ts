import { secret } from '../canaries.ts';
import { localTime, moment } from '../moment.ts';
import type { Random } from '../random.ts';
import type { Values } from '../table.ts';

/** A customer who sees the nodes of a theme, but not as the theme's own customer does. */
export interface Person {
  readonly number: number;
  readonly note: string;
  /** The number of the theme. */
  readonly theme: number;
  readonly values?: Values<'user'>;
}

const [oneNode, noNode, entry, levels, credentials] = [802, 803, 831, 840, 850];
/** The largest number of a column with 64 bits, and of PHP. */
const [largest, largestOfPhp] = ['18446744073709551615', '9223372036854775807'];
const used = (u: string, d: string, of: string): Values<'user'> => ({ u, d, transfer_enable: of });
const day = 86_400;

/** By number, which is never used again for another customer: the recordings refer to it. */
const written: readonly (readonly [number: number, theme: number, note: string, values?: Values<'user'>])[] = [
  [21_001, oneNode, 'banned', { is_banned: '1' }],
  [21_002, oneNode, 'banned administrator', { is_banned: '1', is_admin: '1', class: '0' }],
  [21_003, oneNode, 'banned with the number 2', { is_banned: '2' }],
  [21_004, oneNode, 'shadow banned', { is_shadow_banned: '1' }],
  [21_005, oneNode, 'inactive', { is_inactive: '1' }],
  [21_006, oneNode, 'other language', { locale: 'en-US' }],

  [21_010, levels, 'level 0', { class: '0' }],
  [21_011, levels, 'level 1', { class: '1' }],
  [21_012, levels, 'level 1000, so nodes of group 0 too', { class: '1000' }],
  [21_013, levels, 'group 0', { class: '1001', node_group: '0' }],
  [21_014, levels, 'largest level and group', { class: '65535', node_group: '65535' }],
  [21_015, levels, 'administrator of level 0', { class: '0', node_group: '0', is_admin: '1' }],
  [21_016, levels, 'administrator of level 0 with a group', { class: '0', is_admin: '1' }],

  [21_020, credentials, 'empty password', { passwd: '' }],
  [21_021, credentials, 'password of odd characters', { passwd: `canary-passwd-21021 "/\\' 密码 <&> 🐰: # ` }],
  [21_022, credentials, 'password with the signs of Surge', { passwd: 'canary-passwd-21022, sni=a.example.com # "b"' }],
  [21_023, credentials, 'password that looks like a number', { passwd: '0123456789' }],
  [21_024, credentials, 'smallest port', { port: '0' }],
  [21_025, credentials, 'largest port', { port: '65535' }],
  [21_026, credentials, 'aes-192-gcm', { method: 'aes-192-gcm' }],
  [21_027, credentials, 'aes-256-gcm', { method: 'aes-256-gcm' }],
  [21_028, credentials, 'chacha20-ietf-poly1305', { method: 'chacha20-ietf-poly1305' }],
  [21_029, credentials, 'xchacha20-ietf-poly1305', { method: 'xchacha20-ietf-poly1305' }],
  [21_030, credentials, 'a method that Surge does not have', { method: 'rc4-md5' }],
  [21_031, credentials, 'a method of Shadowsocks 2022', { method: '2022-blake3-aes-128-gcm' }],
  [21_032, credentials, 'empty method', { method: '' }],
  [21_033, credentials, 'a method in capitals', { method: 'AES-128-GCM' }],

  [21_040, entry, 'no entry group, the next number', {}],
  [21_041, entry, 'no entry group, the number after it', {}],
  [21_042, entry, 'entry group 1', { entry_group: '1' }],
  [21_043, entry, 'entry group 2', { entry_group: '2' }],
  [21_044, entry, 'entry group 3', { entry_group: '3' }],
  [21_045, entry, 'entry group 255', { entry_group: '255' }],

  [21_060, oneNode, 'never paid', { class_expire: '1989-06-04 00:05:00' }],
  [21_061, oneNode, 'expired yesterday', { class_expire: localTime(moment - day) }],
  [21_062, oneNode, 'expires this very second in Shanghai', { class_expire: localTime(moment) }],
  [21_063, oneNode, 'expires this very second in UTC', { class_expire: localTime(moment, 'UTC') }],
  [21_064, oneNode, 'expires at the first second of Unix, in UTC', { class_expire: '1970-01-01 00:00:00' }],
  [21_065, oneNode, 'expires at the first second of Unix, in Shanghai', { class_expire: '1970-01-01 08:00:00' }],
  [21_066, oneNode, 'expires after the 32 bits of Unix', { class_expire: '2038-01-19 03:14:08' }],
  [21_067, oneNode, 'expires on the last day', { class_expire: '9999-12-31 23:59:59' }],
  [21_068, oneNode, 'expires on the first day', { class_expire: '1000-01-01 00:00:00' }],
  [21_069, oneNode, 'expires on 29 February', { class_expire: '2028-02-29 12:00:00' }],
  [21_070, oneNode, 'expires in a summer time of Shanghai', { class_expire: '1990-07-01 12:00:00' }],
  [21_071, oneNode, 'expires in the hour that Shanghai left out', { class_expire: '1987-04-12 02:30:00' }],
  [21_072, oneNode, 'expires in the hour that Shanghai had twice', { class_expire: '1987-09-13 01:30:00' }],
  [21_073, oneNode, 'expires in the time before time zones', { class_expire: '1900-12-31 12:00:00' }],
  [21_074, oneNode, 'expires on the day 0', { class_expire: '0000-00-00 00:00:00' }],

  [21_080, oneNode, 'out of traffic', used('64424509440', '53687091200', '107374182400')],
  [21_081, oneNode, 'exactly at the traffic', used('42949672960', '64424509440', '107374182400')],
  [21_082, oneNode, 'nothing used and nothing allowed', used('0', '0', '0')],
  [21_083, oneNode, 'the largest numbers of PHP', used(largestOfPhp, largestOfPhp, largestOfPhp)],
  [
    21_084,
    oneNode,
    'one more than the largest numbers of PHP',
    {
      ...used('9223372036854775808', '9223372036854775808', '9223372036854775808'),
    },
  ],
  [21_085, oneNode, 'the largest numbers of the database', used(largest, largest, largest)],
  [21_086, oneNode, 'more than 53 bits', used('9007199254740993', '123456789012345', '1000000000000001')],
  [21_087, oneNode, 'expired and out of traffic', { ...used('3', '4', '5'), class_expire: localTime(moment - day) }],

  [21_100, oneNode, 'wants mail', { contact_method: '1', im_type: '1', im_value: '123' }],
  [21_101, oneNode, 'wants messages and has no messenger', { contact_method: '2', im_type: '0' }],
  [21_102, oneNode, 'wants messages', { contact_method: '2', im_type: '1', im_value: '123' }],
];

/** The customers that the seed makes. They have no node: what differs is their traffic and their time, in the headers. */
export const fromSeedFirst = 22_001;
export const fromSeedCount = 8;

export const people = (random: Random): readonly Person[] => [
  ...written.map(([number, theme, note, values]) => ({ number, theme, note, ...(values && { values }) })),
  ...Array.from({ length: fromSeedCount }, (_, index) => ({
    number: fromSeedFirst + index,
    theme: noNode,
    note: 'made from the seed',
    values: {
      ...used(String(random.bytes()), String(random.bytes()), String(random.bytes() * 16n)),
      class_expire: localTime(moment + random.whole(-400, 400) * day + random.whole(0, day - 1)),
    },
  })),
];

/** A link whose customer is gone. */
export const linkOfNobody = 21_999;

/** Those whose password is not a canary, because the canary would hide what the password is there to show. */
export const plainPasswords: ReadonlySet<string> = new Set(['', '0123456789']);

export const tokenOf = (customer: number): string => secret.subToken(customer);
