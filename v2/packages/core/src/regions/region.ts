/** Countries and regions with the names and cities that stand for them in the names of nodes. */
const regions: readonly (readonly [code: string, ...names: string[]])[] = [
  ['HK', '香港', 'Hong Kong', 'HKG'],
  ['TW', '台湾', '台灣', '臺灣', '台北', '臺北', 'Taiwan', 'Taipei'],
  ['JP', '日本', '东京', '東京', '大阪', 'Japan', 'Tokyo', 'Osaka', 'JPN'],
  ['SG', '新加坡', '狮城', '獅城', 'Singapore', 'SGP'],
  ['KR', '韩国', '韓國', '首尔', '首爾', 'South Korea', 'Korea', 'Seoul'],
  ['US', '美国', '美國', '洛杉矶', '洛杉磯', '西雅图', '西雅圖', 'United States', 'USA', 'Los Angeles', 'Seattle'],
  ['CA', '加拿大', 'Canada', 'Toronto', 'Vancouver'],
  ['GB', '英国', '英國', '伦敦', '倫敦', 'United Kingdom', 'Britain', 'London', 'UK'],
  ['DE', '德国', '德國', '法兰克福', '法蘭克福', 'Germany', 'Frankfurt'],
  ['FR', '法国', '法國', '巴黎', 'France', 'Paris'],
  ['NL', '荷兰', '荷蘭', 'Netherlands', 'Amsterdam'],
  ['AU', '澳大利亚', '澳大利亞', '澳洲', '悉尼', 'Australia', 'Sydney'],
  ['NZ', '新西兰', '紐西蘭', 'New Zealand'],
  ['MO', '澳门', '澳門', 'Macau', 'Macao'],
  ['CN', '中国', '中國', '大陆', '大陸', 'China'],
  ['IN', '印度', 'India', 'Mumbai'],
  ['TH', '泰国', '泰國', 'Thailand', 'Bangkok'],
  ['VN', '越南', 'Vietnam'],
  ['MY', '马来西亚', '馬來西亞', 'Malaysia'],
  ['ID', '印度尼西亚', '印度尼西亞', '印尼', 'Indonesia', 'Jakarta'],
  ['PH', '菲律宾', '菲律賓', 'Philippines', 'Manila'],
  ['RU', '俄罗斯', '俄羅斯', 'Russia', 'Moscow'],
  ['TR', '土耳其', 'Turkey', 'Türkiye', 'Istanbul'],
  ['BR', '巴西', 'Brazil'],
  ['ZA', '南非', 'South Africa'],
  ['AE', '阿联酋', '阿聯酋', '迪拜', 'United Arab Emirates', 'Dubai', 'UAE'],
  ['CH', '瑞士', 'Switzerland', 'Zurich'],
  ['SE', '瑞典', 'Sweden', 'Stockholm'],
  ['FI', '芬兰', '芬蘭', 'Finland', 'Helsinki'],
  ['NO', '挪威', 'Norway', 'Oslo'],
  ['IT', '意大利', '義大利', 'Italy', 'Milan'],
  ['ES', '西班牙', 'Spain', 'Madrid'],
];

/** The two signs that a phone shows as the flag of this code. */
const flagOf = (code: string): string =>
  String.fromCodePoint(...Array.from(code, (letter) => 0x1f1e6 + letter.charCodeAt(0) - 'A'.charCodeAt(0)));

interface Word {
  readonly code: string;
  readonly length: number;
  readonly pattern: RegExp;
}

function wordFor(code: string, text: string): Word {
  // HK01 is Hong Kong, but BUS is not the US, and neither is Trojan Turkey
  const isLatin = /[a-z]/i.test(text);
  return { code, length: text.length, pattern: new RegExp(isLatin ? `(?<![a-z])${text}(?![a-z])` : text, 'iu') };
}

/** What is looked for, the surest first: a flag, then a name or a city, then a code. */
const kinds: readonly (readonly Word[])[] = [
  regions.map(([code]) => wordFor(code, flagOf(code))),
  regions.flatMap(([code, ...names]) => names.map((name) => wordFor(code, name))),
  regions.map(([code]) => wordFor(code, code)),
];

/**
 * Where a node is, as far as its name says so: a code of two letters, or undefined. Of several the first in the name
 * counts, and where two begin at the same place the longer one, because 印度尼西亚 is not 印度.
 */
export function regionOf(name: string): string | undefined {
  for (const words of kinds) {
    let best: { readonly word: Word; readonly at: number } | undefined;
    for (const word of words) {
      const at = word.pattern.exec(name)?.index;
      if (at === undefined) continue;
      if (!best || at < best.at || (at === best.at && word.length > best.word.length)) best = { word, at };
    }
    if (best) return best.word.code;
  }
  return undefined;
}
