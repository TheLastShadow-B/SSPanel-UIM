import { Random } from '@panel/dataset';

/** What a name of a node can be made of. Much of it only looks like a country. */
const places = [
  ...[
    '香港',
    '台湾',
    '台灣',
    '臺灣',
    '台北',
    '日本',
    '东京',
    '東京',
    '大阪',
    '新加坡',
    '狮城',
    '獅城',
    '韩国',
    '韓國',
    '首尔',
    '首爾',
  ],
  ...[
    '美国',
    '美國',
    '洛杉矶',
    '洛杉磯',
    '西雅图',
    '加拿大',
    '英国',
    '英國',
    '伦敦',
    '德国',
    '德國',
    '法兰克福',
    '法国',
    '巴黎',
    '荷兰',
  ],
  ...[
    '荷蘭',
    '澳大利亚',
    '澳大利亞',
    '澳洲',
    '悉尼',
    '新西兰',
    '紐西蘭',
    '澳门',
    '澳門',
    '中国',
    '中國',
    '大陆',
    '大陸',
    '印度',
  ],
  ...[
    '印度尼西亚',
    '印度尼西亞',
    '印尼',
    '泰国',
    '泰國',
    '越南',
    '马来西亚',
    '馬來西亞',
    '菲律宾',
    '菲律賓',
    '俄罗斯',
    '俄羅斯',
  ],
  ...[
    '土耳其',
    '巴西',
    '南非',
    '阿联酋',
    '阿聯酋',
    '迪拜',
    '瑞士',
    '瑞典',
    '芬兰',
    '芬蘭',
    '挪威',
    '意大利',
    '義大利',
    '西班牙',
  ],
  ...['首', '东', '港', '台', '北京', '上海', '广州', '阿根廷', '波兰', '乌克兰', '墨西哥', '以色列', '印', '中'],
  ...[
    'Hong Kong',
    'HongKong',
    'HKG',
    'Taiwan',
    'Taipei',
    'Japan',
    'Tokyo',
    'Osaka',
    'JPN',
    'Singapore',
    'SGP',
    'Korea',
  ],
  ...[
    'South Korea',
    'North Korea',
    'Seoul',
    'United States',
    'USA',
    'Los Angeles',
    'Seattle',
    'Canada',
    'Toronto',
    'Vancouver',
  ],
  ...[
    'United Kingdom',
    'Britain',
    'London',
    'UK',
    'Germany',
    'Frankfurt',
    'France',
    'Paris',
    'Netherlands',
    'Amsterdam',
  ],
  ...[
    'Australia',
    'Sydney',
    'New Zealand',
    'Macau',
    'Macao',
    'China',
    'India',
    'Mumbai',
    'Thailand',
    'Bangkok',
    'Vietnam',
  ],
  ...[
    'Malaysia',
    'Indonesia',
    'Jakarta',
    'Philippines',
    'Manila',
    'Russia',
    'Moscow',
    'Turkey',
    'Türkiye',
    'Istanbul',
    'Brazil',
  ],
  ...[
    'South Africa',
    'United Arab Emirates',
    'Dubai',
    'UAE',
    'Switzerland',
    'Zurich',
    'Sweden',
    'Stockholm',
    'Finland',
  ],
  ...[
    'Helsinki',
    'Norway',
    'Oslo',
    'Italy',
    'Milan',
    'Spain',
    'Madrid',
    'Austria',
    'Poland',
    'Indiana',
    'Londonderry',
    'Parish',
  ],
] as const;
const codes = [
  ...[
    'HK',
    'TW',
    'JP',
    'SG',
    'KR',
    'US',
    'CA',
    'GB',
    'DE',
    'FR',
    'NL',
    'AU',
    'NZ',
    'MO',
    'CN',
    'IN',
    'TH',
    'VN',
    'MY',
    'ID',
  ],
  ...['PH', 'RU', 'TR', 'BR', 'ZA', 'AE', 'CH', 'SE', 'FI', 'NO', 'IT', 'ES', 'PL', 'UA', 'EU', 'AR', 'IL', 'LA', 'SU'],
] as const;
const others = [
  ...[
    '01',
    '2',
    '#3',
    'IPLC',
    'BGP',
    'Trojan',
    'bus',
    'focus',
    'Node',
    'x1.5',
    'premium',
    '专线',
    '中转',
    '原生',
    'IN-A-BOX',
  ],
  ...[
    'my node',
    'no.1',
    'it',
    'is',
    'US2',
    'usa1',
    'sgp-3',
    'De Luxe',
    'é',
    'ß',
    'ſ',
    'K',
    'İ',
    'ı',
    '🐰',
    '⚡',
    '🏴',
    '<b>',
    '%',
    '_',
    '\\',
  ],
] as const;
const between = [
  '',
  ' ',
  ' ',
  '-',
  '_',
  ' | ',
  '.',
  '/',
  ', ',
  '\t',
  '·',
  '・',
  '　',
  '\u{200b}',
  '+',
  '0',
  "'",
] as const;

/** Letters that are an s or a k when capitals do not count, though they do not look so: U+017F and U+212A. */
const folded = [
  ...['\u017fingapore 1', 'To\u212Ayo', 'O\u017faka', 'Hong \u212Aong', '\u017feoul', 'U\u017fA', '\u017fE', 'E\u017f'],
  ...['H\u212A 01', 'U\u212A 2', '\u017fg-3', 'u\u017f 4', '\u017fUS', 'h\u212A\u212A'],
] as const;

const flagOf = (code: string): string =>
  Array.from(code, (letter) => String.fromCodePoint(0x1f1a5 + (letter.codePointAt(0) ?? 0))).join('');

/** Capitals as somebody in a hurry would write them. */
function written(random: Random, text: string): string {
  const way = random.whole(1, 10);
  if (way === 1) return text.toUpperCase();
  if (way <= 3) return text.toLowerCase();
  if (way === 4) return Array.from(text, (letter) => (random.percent(50) ? letter.toUpperCase() : letter)).join('');
  return text;
}

/** So many different names of nodes, for the question in which country each of them is. */
export function madeUpNames(count: number): readonly string[] {
  const random = new Random(1, 'names');
  const names = new Set<string>([...places, ...codes, ...others, ...codes.map(flagOf), ...folded, '', ' ']);
  while (names.size < count) {
    let name = '';
    for (let parts = random.pick([1, 2, 2, 3, 3, 4]); parts > 0; parts--) {
      const kind = random.whole(1, 10);
      const part =
        kind <= 4
          ? written(random, random.pick(places))
          : kind <= 7
            ? written(random, random.pick(codes))
            : kind === 8
              ? flagOf(random.pick(codes))
              : random.pick(others);
      name += part + random.pick(between);
    }
    names.add(name);
  }
  return [...names];
}
