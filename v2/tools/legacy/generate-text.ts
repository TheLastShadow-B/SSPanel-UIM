import type { Random } from './random.ts';

/** Words that YAML or the extension reads as something else than text, and near misses. */
const words =
  '~ null Null NULL nUll y Y n N yes Yes YES no No NO on On ON off Off OFF true True TRUE false False FALSE tRue yEs none . .. ... --- -- - ---x ...x ? : # , [ ] { } [] {} & * ! | > % @ ` " \' = << -> :: .nan .NaN .NAN .inf .Inf .INF -.inf +.INF nan inf INF NAN 0 00 -0 +0 1 -1 +1 0x 0x1F 0b 0b01 0o7 08 07 1e5 1e+5 1.0e+5 1.5E-3 1.e+0 1_000 1,5 1. .5 -.5 +. -. 1:30 1:30:00 1:60 :30 0:0 12:3.4 443-8443 2001-12-14 2001-1-2 2001-12-14t21:59:43.10-05:00'.split(
    ' ',
  );

/** Characters that decide a style, an escape or a fold, one at a time. */
const hardCharacters = [
  ...Array.from('  \t\n\r:#-?,[]{}&*!|>\'"%@`/\\~=<.+_0'),
  '\0',
  '\u0001',
  '\u0007',
  '\b',
  '\v',
  '\f',
  '\u001b',
  '\u001f',
  '\u007f',
  '\u0080',
  '\u0085',
  '\u009f',
  '\u00a0',
  '\u00ad',
  '\u00ff',
  '\u0100',
  '\u07ff',
  '\u0800',
  '\u200b',
  '\u200d',
  '\u2028',
  '\u2029',
  '\u3000',
  '\ud7ff',
  '\ue000',
  '\ufe0f',
  '\ufeff',
  '\ufffd',
  '\ufffe',
  '\uffff',
  '\u{10000}',
  '\u{1f600}',
  '\u{10ffff}',
];

/** Pieces of what people and programs write into names, settings and rules. */
const pieces = [
  '香港',
  '日本 東京',
  '美国洛杉矶',
  '节点',
  '🇭🇰',
  '🇯🇵 ',
  '👨‍👩‍👧',
  'é',
  'Привет',
  'HK 01',
  'IEPL',
  '1.5x',
  'the',
  'quick brown fox',
  'node',
  'example.com',
  'https://sub.example.com/path/to?token=0123abcd&flag=1',
  'DOMAIN-SUFFIX,example.com,Default Proxy',
  'RULE-SET,cn,DIRECT,no-resolve',
  'IP-CIDR,192.0.2.0/24,DIRECT',
  '2001:db8::1',
  'tls://192.0.2.53#Global',
  '+.example.com',
  '*',
  '(?i)hk|hong ?kong|港',
  '^(?!.*(?:expire|traffic)).*$',
  ': ',
  ' #',
  ' - ',
  ', ',
  '  ',
  "it's",
  '"quoted"',
  String.raw`C:\dir`,
  '\n',
  '\n\n',
  ' \n',
  '\n ',
  '\n\t',
];

const hex = '0123456789abcdef';
const base64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export class Texts {
  readonly #random: Random;

  constructor(random: Random) {
    this.#random = random;
  }

  #from(alphabet: string, length: number): string {
    return this.#random.list(length, () => alphabet.charAt(this.#random.int(0, alphabet.length - 1))).join('');
  }

  uuid(): string {
    return [8, 4, 4, 4, 12].map((length) => this.#from(hex, length)).join('-');
  }

  key(): string {
    return `${this.#from(base64, this.#random.pick([21, 43]))}=`;
  }

  /** Short hex, as in a short-id of REALITY: often digits only, and then it looks like a number. */
  shortId(): string {
    return this.#from(this.#random.pick([hex, '0123456789', '01', '0123456789e']), this.#random.int(0, 8) * 2);
  }

  /** A name of a node, as an operator writes it. */
  nodeName(): string {
    const r = this.#random;
    const place = r.pick([
      '🇭🇰 香港',
      '🇯🇵 日本 東京',
      '🇺🇸 US Los Angeles',
      'SG',
      '台湾',
      'HK-IEPL',
      "L'Île",
      '[Test]',
      '德国 #1',
    ]);
    return `${place}${r.pick([' ', '-', '', ' | ', ': '])}${r.pick(['01', '2', 'x1.5', 'Vision', '(备用)', '1.0x ', 'IPv6'])}`;
  }

  /** What could be a number: made of the characters that numbers are made of. */
  numberLike(): string {
    const r = this.#random;
    return r.weighted([
      [3, () => this.#from('0123456789', r.int(1, 20))],
      [4, () => this.#from('00112358.:_,+-eE', r.int(1, 9))],
      [
        3,
        () =>
          `${r.pick(['', '+', '-', ' '])}${this.#from('0123456789_,', r.int(0, 4))}.${this.#from('0059_', r.int(0, 4))}${r.pick(['', '', ' ', '\t', 'e+5', 'E-10', 'e+0', 'e5', 'e+', 'e-05'])}`,
      ],
      [
        2,
        () =>
          `${r.pick(['', '-'])}${r.pick(['0x', '0b', '0', '0o'])}${this.#from(r.pick(['01', '01234567_', '0123456789abcdefABCDEF_', '89g']), r.int(0, 6))}`,
      ],
      [
        3,
        () =>
          `${r.pick(['', '1', '12', '0', '1_0', '00'])}${r.list(r.int(1, 3), () => `:${this.#from('0123456789', r.int(0, 3))}`).join('')}${r.pick(['', '', '.', '.5', '.0', '.0_', ' '])}`,
      ],
    ]);
  }

  /** What could be a date: one written correctly, then usually damaged a little. */
  dateLike(): string {
    const r = this.#random;
    const digits = (length: number): string => this.#from('0123456789', length);
    const date = [digits(4), digits(r.pick([1, 2, 2])), digits(r.pick([1, 2, 2]))].join('-');
    const time = [digits(r.pick([1, 2, 2])), digits(2), digits(r.pick([0, 1, 2, 2, 2]))].join(':');
    const end = r.pick([
      '',
      '',
      '.',
      '.123',
      'Z',
      ' Z',
      '+8',
      '+08',
      ' +08:00',
      '-0800',
      '+080',
      '+08:0',
      ' ',
      '.5 ',
      'z',
      '+08:00 ',
    ]);
    const text = `${r.pick(['', '', '', ' '])}${date}${r.chance(0.3) ? '' : `${r.pick([' ', 'T', 't', '  ', '\t', '', 'T '])}${time}${end}`}`;
    return r.chance(0.4) ? this.#damage(text) : text;
  }

  #damage(text: string): string {
    const r = this.#random;
    const at = r.int(0, text.length);
    const change = r.pick(['', r.pick(hardCharacters), r.pick(Array.from('0123456789:-. '))]);
    return `${text.slice(0, at)}${change}${text.slice(at + r.int(0, 1))}`;
  }

  /** Words up to and beyond the column where lines are folded, with single and double spaces. */
  long(): string {
    const r = this.#random;
    const target = r.weighted([
      [4, () => r.int(70, 100)],
      [3, () => r.int(100, 400)],
      [1, () => r.int(400, 2000)],
    ]);
    const separators = r.pick([[' '], [' ', ' ', '  '], [' ', '\n'], [' ', '   ', '\u2028'], [' ', ' \\ ', '" ']]);
    const unit = r.pick([
      () => this.#from('abcdefgh', r.int(1, 12)),
      () => r.pick(pieces),
      () => this.#from('香港日本东京节点', r.int(1, 6)),
      () => this.#from('ab', r.int(60, 90)),
    ]);
    let text = r.pick(['', '', '', ' ', '- ', '"', "'", '\n']);
    while (text.length < target) text += unit() + r.pick(separators);
    return r.chance(0.8) ? text.trimEnd() : text;
  }

  text(): string {
    const r = this.#random;
    const text = r.weighted([
      [3, () => r.pick(words)],
      [3, () => this.numberLike()],
      [2, () => this.dateLike()],
      [6, () => r.list(r.int(1, 5), () => r.pick(pieces)).join(r.pick(['', '', ' ', ',']))],
      [4, () => r.list(r.int(1, 6), () => r.pick(hardCharacters)).join(r.pick(['', '', 'a', ' ']))],
      [3, () => this.long()],
      [3, () => this.nodeName()],
      [1, () => this.uuid()],
      [1, () => this.key()],
      [1, () => this.shortId()],
      [2, () => this.#from('abcdefghijklmnopqrstuvwxyz-_ .:/', r.int(0, 24))],
      [1, () => String.fromCodePoint(...r.list(r.int(1, 8), () => this.#anyCharacter()))],
    ]);
    if (!r.chance(0.15)) return text;
    const at = r.pick([0, text.length, r.int(0, text.length)]);
    // not in the middle of a pair, which would be broken text
    const hard = `${text.slice(0, at)}${r.pick(hardCharacters)}${text.slice(at)}`;
    return hard.isWellFormed() ? hard : text;
  }

  #anyCharacter(): number {
    const r = this.#random;
    const code = r.weighted([
      [3, () => r.int(0, 0xff)],
      [3, () => r.int(0x100, 0xffff)],
      [1, () => r.int(0x10000, 0x10ffff)],
    ]);
    return code >= 0xd800 && code <= 0xdfff ? 0xfffd : code;
  }

  /** The bytes of a string that is not UTF-8, in hex: a good one with something wrong in it. */
  broken(): string {
    const r = this.#random;
    const wrong = r.pick([
      '80',
      'c0af',
      'c3',
      'e28280e2',
      'eda080',
      'edbfbf',
      'f0808080',
      'f4908080',
      'f5808080',
      'ff',
      'e282',
      'f09f98',
    ]);
    const good = Buffer.from(this.nodeName()).toString('hex');
    return r.pick([wrong, `${good}${wrong}`, `${wrong}${good}`, `${good}${wrong}${good}`]);
  }

  /** The key of a map, often one that PHP turns into an int, and around the 128 bytes libyaml allows on one line. */
  key128(): string {
    const r = this.#random;
    return r.weighted([
      [2, () => this.#from('abc', r.int(125, 131))],
      [1, () => '节'.repeat(r.int(41, 44)) + this.#from('ab', r.int(0, 3))],
      [1, () => `${this.#from('abc ', r.int(110, 128))}${r.pick(['', "'", ':', '🇭🇰', '\n'])}`],
    ]);
  }

  settingName(): string {
    return this.#random.pick(
      'name type server port password cipher udp tls uuid plugin plugin-opts ws-opts path headers Host short-id proxies url interval rules dns nameserver filter behavior on off y n null 443 8080 0 1 -1 07 -0 +.lan a:b'.split(
        ' ',
      ),
    );
  }
}
