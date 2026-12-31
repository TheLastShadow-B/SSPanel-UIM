import type { Question } from '../../packages/legacy/src/testing/questions.ts';
import type { Wire, WireKey } from '../../packages/legacy/src/testing/wire.ts';
import { float, Generator, int, map } from './generate.ts';
import { Random } from './random.ts';

/** The questions of `panel check legacy`: at least one for every rule in packages/legacy, under its name. */
export function caseQuestions(): { rule: string; question: Question }[] {
  const cases: { rule: string; question: Question }[] = [];
  const add = (rule: string, questions: readonly Question[]): void => {
    cases.push(...questions.map((question) => ({ rule, question })));
  };
  const json = (rule: string, ...values: Wire[]): void => {
    add(
      `JSON: ${rule}`,
      values.map((value) => ({ function: 'json', value })),
    );
  };
  const yaml = (rule: string, ...values: Wire[]): void => {
    add(
      `YAML: ${rule}`,
      values.map((value) => ({ function: 'yaml', value })),
    );
  };
  /** Each text as the value of a key, as nearly all texts of a subscription are. */
  const yamlText = (rule: string, ...texts: string[]): void => {
    yaml(rule, ...texts.map((text) => map({ key: text })));
  };
  const keys = (...names: WireKey[]): Wire => ({ m: names.map((name, index) => [name, int(index)] as const) });
  const nested = (depth: number): Wire => {
    let value: Wire = [];
    for (let level = 1; level < depth; level++) value = [value];
    return value;
  };
  const range = (first: number, last: number): number[] =>
    Array.from({ length: last - first + 1 }, (_, i) => first + i);

  // --- values ---

  const intMax = 2n ** 63n - 1n;
  const intLike: WireKey[] = [
    '7',
    '-7',
    '07',
    '-0',
    '+7',
    '7.0',
    ' 7',
    '',
    '9223372036854775807',
    '9223372036854775808',
    '-9223372036854775808',
    '-9223372036854775809',
  ];
  for (const write of [json, yaml]) {
    write('null and booleans', null, true, false);
    write('an int has 64 bits', int(0), int(-1), int(443), int(2n ** 53n + 1n), int(intMax), int(-intMax - 1n));
    write('a float without a fraction looks like an int', float(0), float(1), float(100), float(-20));
    write('minus zero keeps its sign', float(-0));
    write(
      'a float has the fewest digits that name it',
      float(0.1),
      float(0.1 + 0.2),
      float(1.5),
      float(-2.75),
      float(1 / 3),
      float(123456789.12345678),
    );
    write(
      'a float above 17 digits gets an exponent',
      float(1e15),
      float(1e16),
      float(1e17),
      float(1e18),
      float(123456789012345680),
      float(1.5e18),
      float(-1e25),
      float(Number.MAX_VALUE),
    );
    write(
      'a float below 0.0001 gets an exponent',
      float(0.001),
      float(0.0001),
      float(0.00012),
      float(0.00001),
      float(1.5e-7),
      float(-1e-10),
      float(5e-324),
    );
    write('an empty array is a list', [], { m: [] }, map({ a: [] }), [[]]);
    write(
      'keys 0 to n-1 in order are a list',
      {
        m: [
          [int(0), 'a'],
          [int(1), 'b'],
        ],
      },
      {
        m: [
          ['0', 'a'],
          ['1', 'b'],
        ],
      },
    );
    write(
      'any other keys are a map',
      {
        m: [
          [int(1), 'a'],
          [int(0), 'b'],
        ],
      },
      {
        m: [
          [int(1), 'a'],
          [int(2), 'b'],
        ],
      },
      {
        m: [
          [int(0), 'a'],
          ['b', 'b'],
        ],
      },
    );
    write(
      'keys keep their order, and a repeated one its place',
      keys('z', int(9), 'a', int(1)),
      {
        m: [
          ['a', int(1)],
          ['b', int(2)],
          ['a', int(3)],
        ],
      },
      {
        m: [
          ['7', int(1)],
          ['b', int(2)],
          [int(7), int(3)],
        ],
      },
    );
    write('a key that reads as an int is one', keys(...intLike));
    write(
      'a string that is not UTF-8 is refused',
      { b: 'ff' },
      { b: '61c3' },
      { b: 'c0af' },
      { b: 'eda080' },
      { b: 'f4908080' },
      map({ a: { b: 'e282' } }),
    );
    write('bytes that are UTF-8 are text', { b: 'e9a699e6b8af' });
  }

  // --- JSON ---

  json('INF and NAN are refused', float(Infinity), float(-Infinity), float(NaN), [int(1), float(NaN)]);
  json('arrays may be 512 deep', nested(512), nested(513));
  json('"/" is escaped', 'a/b', '//', map({ 'a/b': 'https://example.com/' }));
  json('quotes and backslashes are escaped', '"', '\\', String.raw`C:\dir "x"`);
  json('control characters have a short escape or a number', '\b\f\n\r\t', '\0\u0001\u000b\u001b\u001f');
  json('DEL and all other ASCII stay', '\u007f', " !#$%&'()*+,-.:;<=>?@[]^_`{|}~");
  json('all beyond ASCII is escaped', 'é', '香港', '\u0080\u00a0\u2028\u2029\ufeff\uffff');
  json('a character outside the BMP is two escapes', '🇭🇰', '\u{10000}\u{10ffff}');

  // --- ETag ---

  const headers = ['', '{etag}', '{etag}, W/"0"', '"{etag}"', 'w/{etag}', '*'];
  const user = map({ id: int(1), node_speedlimit: float(0), passwd: 'a/b+c==' });
  add(
    'ETag: only exactly the same header gives a 304',
    headers.map((header) => ({ function: 'etag', value: [user], header })),
  );
  add(
    'ETag: the hash of the JSON of the data part',
    [
      ...[[], map({ server: 'hk1.example.com', custom_config: [] }), ['香港'], { b: 'ff' }].map((value) => [value]),
      // xxh64 treats less than 32 bytes, and what is left of the last 32, on its own
      ...range(20, 52).map((length) => ['a'.repeat(length)]),
    ].map((value) => ({ function: 'etag', value, header: '' })),
  );

  // one level more than the data: PHP encodes the whole body too
  const depths = [510, 511, 512, 513].map(nested);
  add('ETag: the body counts as one level of the 512', [
    ...depths.map((value) => ({ function: 'etag', value, header: '' }) as const),
    ...depths.map((value) => ({ function: 'etag', value: map({ a: value }), header: '{etag}' }) as const),
  ]);

  // --- YAML: the extension ---

  yaml('INF and NAN are written without quotes', float(Infinity), float(-Infinity), float(NaN));
  yamlText('what reads as null is quoted', '', '~', 'null', 'Null', 'NULL', 'nUll');
  yamlText(
    'what reads as a boolean is quoted',
    ...'y Y n N yes Yes YES no No NO on On ON off Off OFF true True TRUE false False FALSE yEs tRue'.split(' '),
  );
  yamlText(
    'what reads as an int is quoted',
    ...'0 00 7 -7 +7 07 08 0x1F 0x 0xg 0b01 0b 0b2 0o7 1_000 1,5 _1 12345678901234567890 1a'.split(' '),
    ' 7',
    '7 ',
    '7\t',
    '- 7',
  );
  yamlText(
    'what reads as a float is quoted',
    ...'1.5 1. .5 . -. +. ._ 1.5.2 1e5 1e+5 1.0e5 1.0e+5 1.0e+0 1.0e+05 1.5E-3 0.0 00.5 .nan .NaN .NAN .Nan nan .inf -.inf +.INF .iNf'.split(
      ' ',
    ),
    '. ',
    ' .',
    ' .nan',
    '.nan ',
  );
  yamlText(
    'what reads as a number in base 60 is quoted',
    ...'1:30 1:30:00 1:60 1:5 1:05 1:005 :30 :3 0:0 1: 01:30 -1:30 1_0:30 1:30.5 1:30. 1:30.0_ 1:30:'.split(' '),
  );
  yamlText(
    'what reads as a date is quoted',
    ...'2001-12-14 2001-1-2 2001-12-1 01-12-14 2001-12-14T 2001-12-14T21:59:43 2001-1-2t1:59:43 2001-12-14T21:59:4 2001-12-14T21:59:4. 2001-12-14T21:59:43.10 2001-12-14T21:59:43Z 2001-12-14T21:59:Z 2001-12-14T21:59:43+8 2001-12-14T21:59:43+08:00 2001-12-14T21:59:43-0800 2001-12-14T21:59:43+080 2001-12-14T21:59:43+08:0 2001-12-14T21:59:43z'.split(
      ' ',
    ),
    '2001-12-14 21:59:43',
    ' 2001-12-14',
    '2001-12-14 ',
    '2001-12-14  21:59:43.1 Z ',
    '2001-12-14 21:59:43 ',
    '2001-12-14 21:59:43+08 ',
    '2001-12-14 21:59: ',
  );
  yaml(
    'an int key has no quotes, and a text key has them when it reads as something else',
    keys(int(443), 'yes', '08', '1.5', '', 'null', '2001-12-14', '-0'),
  );

  // --- YAML: libyaml ---

  yaml('the marks of the document', 'text', int(1), [], ['a'], map({ a: 'b' }));
  yaml('a list below a key is not indented', map({ rules: ['a', 'b'], next: 'c' }));
  yaml(
    'lists and maps in lists start on the line of the "-"',
    [['a', ['b']], 'c'],
    [map({ a: int(1), b: [map({ c: int(2) })] })],
    map({ a: map({ b: map({ c: 'd' }) }) }),
  );
  yamlText(
    'an indicator at the start needs quotes',
    ...'#,[]{}&*!|>\'"%@`'.split('').map((sign) => `${sign}a`),
    '*',
    '+.lan',
  );
  yamlText(
    '"?", ":" and "-" at the start need quotes before a blank',
    '?',
    '? a',
    '?a',
    ':',
    ': a',
    ':a',
    '-',
    '- a',
    '-a',
    '-\u2028a',
  );
  yamlText(
    '": " and " #" need quotes',
    'a: b',
    'a:b',
    'a:',
    'a #b',
    'a#b',
    'a\u00a0#b',
    'a:\u2028b',
    '2001:db8::7',
    'tls://192.0.2.53#Global',
  );
  yamlText(
    'other signs inside need none',
    'a, b',
    '[a]b',
    'a [b] {c}',
    'a?',
    "it's",
    'DOMAIN-SUFFIX,example.com,Default Proxy',
  );
  yamlText('the marks of a document at the start need quotes', '---', '--- a', '---a', '...', '...a', '--', '..');
  yamlText('spaces at the edges need quotes', ' a', 'a ', ' ', '  ', "'a ");
  yamlText('a single quote is doubled', "'a'", "# it's");
  yamlText(
    'a tab and other characters that are not printable need double quotes',
    'a\tb',
    '\0',
    '\u0007\b\u000b\f\r\u001b',
    '\u0001\u007f',
    '\u0080\u0085\u009f',
    '\ufeff',
    '\ufffe\uffff',
  );
  yamlText('printable characters beyond ASCII stay', '香港', 'é', '\u00a0', '\u00ad', '\ud7ff\ue000\ufffd', '\u200b');
  yamlText('characters outside the BMP are escaped', '🇭🇰 香港', '\u{10000}', '\u{10ffff}');
  yamlText('quotes and backslashes are escaped only in double quotes', String.raw`a\b"c`, 'a\t\\"');
  yamlText('a text with a line break is a block', 'a\nb', 'a\n\nb', 'a\n b', 'a\n\u2028b');
  yamlText('the end of a block has a sign', 'a\n', 'a\n\n', '\n', '\n\n', 'a\nb');
  yamlText('a block that starts with a space or a break says how far it is indented', ' a\nb', '\na', ' a\n');
  yamlText('a text with a line break that no block can hold gets double quotes', 'a \nb', 'a\nb ', 'a\n\tb', '🇭🇰\nb');
  yamlText(
    'LINE SEPARATOR is a line break in single quotes',
    'a\u2028b',
    'a\u2028',
    '\u2029a',
    'a\u2028 b',
    'a \u2028b',
  );
  yaml('a block in a list and at the top', ['a\nb', 'c'], 'a\nb\n', [map({ a: 'b\nc\n' })]);
  yaml('a block is never a key', keys('a\nb', 'a\u2028b'));

  // the space behind the word is in the columns 80 to 84 or so, and a line is folded only behind column 80
  const around = range(70, 78).map((length) => 'a'.repeat(length));
  yamlText('a plain text is folded at a space behind column 80', ...around.map((word) => `${word} b`));
  yamlText('a text in single quotes is folded at a space behind column 80', ...around.map((word) => `#${word} b`));
  yamlText('a text in double quotes is folded at a space behind column 80', ...around.map((word) => `\t${word} b`));
  const long = 'a'.repeat(90);
  yamlText(
    'two spaces are not folded, except in double quotes',
    `${long}  b`,
    `#${long}  b`,
    `\t${long}  b`,
    `\t${long}   b`,
  );
  yamlText('a space at the edge is not folded', `#${long} `, `\t${long} `);
  yamlText(
    'a character counts as one column, an escape as all of its own',
    `${'香'.repeat(76)} b`,
    `${'香'.repeat(75)} b`,
    `${'🇭'.repeat(8)} b`,
    `${'🇭'.repeat(7)} b`,
  );
  yamlText(
    'a long text is folded more than once',
    'the quick brown fox '.repeat(20).trim(),
    "'the quick brown fox ".repeat(12),
    '\tthe quick brown fox'.repeat(20),
  );
  yaml('a folded line is indented deeper than its key', map({ a: map({ b: [`${long} b`] }) }));
  yaml('a key is never folded', keys(`${'a'.repeat(85)} b`, `#${'a'.repeat(85)} b`, `\t${'a'.repeat(85)} b`));
  yaml(
    'a key of more than 128 bytes stands behind a "?"',
    keys('a'.repeat(128), 'b'.repeat(129), '香'.repeat(42), '香'.repeat(43)),
    map({ ['a'.repeat(129)]: ['b', map({ c: 'd' })] }),
    map({ ['a'.repeat(129)]: map({ b: ['c'] }) }),
    map({ [`${'a'.repeat(100)} ${'b'.repeat(100)}`]: [] }),
  );

  // --- time ---

  const at = (moment: string): { i: string } => int(Date.parse(moment) / 1000);
  const both = (zone: string, moments: readonly string[]): Question[] =>
    moments.flatMap((moment) =>
      (['datetime', 'hour'] as const).map((name) => ({ function: name, value: at(moment), zone })),
    );
  const texts = (zone: string, values: readonly (string | null)[]): Question[] =>
    values.map((value) => ({ function: 'strtotime', value, zone }));

  const shanghai = 'Asia/Shanghai';
  add('time: a moment in the configured zone', [
    ...both(shanghai, [
      '1970-01-01T00:00:00Z',
      '1969-12-31T23:59:59Z',
      '2026-03-01T01:30:00Z',
      '2026-12-31T16:00:00Z',
      '1989-06-03T15:05:00Z',
    ]),
    ...both('UTC', ['2026-03-01T01:30:00Z', '2026-12-31T23:59:59Z']),
    ...both('America/New_York', [
      '2026-03-08T06:59:59Z',
      '2026-03-08T07:00:00Z',
      '2026-11-01T05:30:00Z',
      '2026-11-01T06:30:00Z',
    ]),
    ...both('Asia/Kathmandu', ['2026-03-01T18:14:59Z', '2026-03-01T18:15:00Z']),
  ]);
  add(
    'time: a year has at least four digits',
    both('UTC', ['0999-12-31T23:59:59Z', '0001-01-01T00:00:00Z', '-000001-11-30T00:00:00Z', '+010000-01-01T00:00:00Z']),
  );
  add('time: the text of a DATETIME', [
    ...texts(shanghai, [
      '2026-03-01 09:30:00',
      '1970-01-01 08:00:00',
      '1970-01-01 00:00:00',
      '1989-06-04 00:05:00',
      '9999-12-31 23:59:59',
      '1000-01-01 00:00:00',
    ]),
    ...texts('UTC', ['2026-03-01 09:30:00', '2038-01-19 03:14:08']),
  ]);
  add('time: an empty text gives false, and null throws', texts(shanghai, ['', null]));
  add(
    'time: a day that does not exist is carried over',
    texts(shanghai, [
      '0000-00-00 00:00:00',
      '2026-02-30 12:00:00',
      '2026-04-31 00:00:00',
      '2026-00-00 00:00:00',
      '2026-05-00 00:00:00',
    ]),
  );
  add('time: the skipped hour is read as if the clock had not changed', [
    ...texts('Europe/Berlin', [
      '2026-03-29 01:59:59',
      '2026-03-29 02:00:00',
      '2026-03-29 02:30:00',
      '2026-03-29 03:00:00',
    ]),
    ...texts('America/New_York', [
      '2026-03-08 01:59:59',
      '2026-03-08 02:00:00',
      '2026-03-08 02:30:00',
      '2026-03-08 03:00:00',
    ]),
    ...texts('Australia/Lord_Howe', ['2026-10-04 02:00:00', '2026-10-04 02:15:00', '2026-10-04 02:30:00']),
    ...texts(shanghai, ['1991-04-14 02:00:00', '1991-04-14 02:30:00', '1991-04-14 03:00:00']),
  ]);
  add('time: the doubled hour is the first one', [
    ...texts('Europe/Berlin', [
      '2026-10-25 01:59:59',
      '2026-10-25 02:00:00',
      '2026-10-25 02:30:00',
      '2026-10-25 03:00:00',
    ]),
    ...texts('America/New_York', [
      '2026-11-01 00:59:59',
      '2026-11-01 01:00:00',
      '2026-11-01 01:30:00',
      '2026-11-01 02:00:00',
    ]),
    ...texts('Europe/London', ['2026-10-25 01:00:00', '2026-10-25 01:30:00']),
    ...texts('Australia/Lord_Howe', ['2026-04-05 01:30:00', '2026-04-05 01:45:00', '2026-04-05 02:00:00']),
    ...texts(shanghai, ['1991-09-15 01:00:00', '1991-09-15 01:30:00', '1991-09-15 02:00:00']),
  ]);

  // --- the panel's shapes, and anything else ---

  const generator = new Generator(new Random(6));
  const proxies = Array.from({ length: 6 }, () => generator.proxy());
  yaml('nodes of a subscription', map({ 'mixed-port': int(7890), proxies, rules: ['MATCH,Final Match'] }));
  json('users of a node', generator.users(5));
  for (const name of ['json', 'yaml', 'etag', 'strtotime'] as const) {
    add(
      `random values for ${name}`,
      Array.from({ length: 12 }, () => generator.question(name)),
    );
  }
  return cases;
}
