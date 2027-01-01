import { canaries, derivedKeys, makeDataset, moment, Random } from '@panel/dataset';
import { isObject, object, parseJson, type JsonObject } from '../../lib/json.ts';
import type { Check } from '../../runner/check.ts';
import { askPanel, type Answer, type Ask, type Caller } from './ask.ts';
import { Expected } from './expected.ts';
import { Judge } from './judge.ts';
import { addOwnRows, brokenConfigs } from './own-rows.ts';
import { compareHistories, readPhp } from './php.ts';
import { histories, seeds } from './questions.ts';
import { number, Tables, text, type Row } from './rows.ts';
import { clockIn } from './zone.ts';

const list = '/api/v1/admin/nodes';
const statusList = `${list}/status`;

/** The zone of each panel: the usual one, and one with half hours that changes its clocks a week after the moment. */
const zones: Readonly<Record<(typeof seeds)[number], string>> = { 1: 'Asia/Shanghai', 2: 'America/St_Johns' };
const clockChange = Date.UTC(2026, 2, 8, 5, 30) / 1000;

/** A question, and what has to be true of the answer. */
interface Question extends Ask {
  readonly judge: (judge: Judge, answer: Answer, where: string) => void;
}

const bodyOf = ({ body }: Answer): unknown => {
  try {
    return parseJson(body);
  } catch {
    return undefined;
  }
};

/** An answer that worked, with exactly this in it. */
const worked =
  (body: () => unknown): Question['judge'] =>
  (judge, answer, where) => {
    judge.equal(200, answer.status, `${where}: the status`);
    if (answer.status === 200) judge.equal(body(), bodyOf(answer), where);
  };

/** A refusal with this status and code, and the field that is wrong when it is about one. */
const refused =
  (status: number, code: string, field?: string): Question['judge'] =>
  (judge, answer, where) => {
    const body = bodyOf(answer);
    const { code: given, errors, data } = isObject(body) ? body : {};
    judge.equal(`${status} ${code}`, `${answer.status} ${String(given)}`, where);
    judge.holds(data === undefined, `${where}: a refusal with data`);
    if (field === undefined) return;
    const fields = Array.isArray(errors) ? errors.map((one: unknown) => object(one, 'an error')['field']) : [];
    judge.equal([field], fields, `${where}: the fields that are wrong`);
  };

const withMeta = (data: readonly unknown[], more: object = {}) => ({
  data,
  meta: { total: data.length, ...more, next_cursor: null },
});

type Filters = Readonly<Record<string, string>>;
const pathOf = (filters: Filters): string => {
  const query = new URLSearchParams(filters).toString();
  return query === '' ? list : `${list}?${query}`;
};

/** Letter for letter: what has more letters in capitals, as ß has, stays as it is. */
const oneCase = (text: string): string =>
  Array.from(text, (letter) => {
    const capital = letter.toUpperCase();
    return capital.length === letter.length ? capital.toLowerCase() : letter;
  }).join('');

/** Whether a node is one of those that are asked for. */
function passes(row: JsonObject, filters: Filters): boolean {
  const { q, protocol, country, status, visible, level, group } = filters;
  const state = isObject(row['status']) ? row['status']['state'] : undefined;
  const sought = (field: string): boolean => oneCase(String(row[field])).includes(oneCase(q ?? ''));
  return (
    (q === undefined || sought('name') || sought('address')) &&
    (protocol === undefined || row['protocol'] === protocol) &&
    (country === undefined || (country === 'none' ? row['country'] === null : row['country'] === country)) &&
    (status === undefined || (status === 'problem' ? row['problem'] !== null : state === status)) &&
    (visible === undefined || String(row['visible']) === visible) &&
    (level === undefined || String(row['level']) === level) &&
    (group === undefined || String(row['group']) === group)
  );
}

/** Every value that a filter can have, and some together. */
function filtersFor(rows: readonly JsonObject[], random: Random): readonly Filters[] {
  const values = {
    q: [
      ...[
        '',
        ' ',
        '%',
        '_',
        '100%',
        '<b',
        '"',
        "'",
        '\\',
        '🐰',
        '{{',
        '香港',
        'NODE',
        'node-5',
        'EXAMPLE.com',
        'a_b',
        'nobody',
      ],
      ...['straße', 'äöü', 'the same name', '2001:DB8', 'second.', ';port=443#', 'x'.repeat(255)],
    ],
    protocol: [
      'shadowsocks',
      'shadowsocks_2022',
      'tuic',
      'wireguard',
      'vmess',
      'vless',
      'trojan',
      'hysteria2',
      'unknown',
    ],
    country: ['HK', 'JP', 'US', 'KR', 'SG', 'DE', 'FR', 'none'],
    status: ['never', 'online', 'late', 'offline', 'problem'],
    visible: ['true', 'false'],
    level: ['0', '1', '2', '9', '65535'],
    group: ['0', '1', '2', '3', '9', '65535'],
  } as const;
  const one = Object.entries(values).flatMap(([name, all]) => all.map((value): Filters => ({ [name]: value })));
  // some together, taken from a node that there is, so that more than nothing comes out
  const several = Array.from({ length: 60 }, (): Filters => {
    const row = rows[random.whole(0, rows.length - 1)] ?? {};
    const status = isObject(row['status']) ? String(row['status']['state']) : 'never';
    const all: Filters = {
      q: String(row['name']).slice(0, random.whole(1, 4)),
      protocol: String(row['protocol']),
      country: typeof row['country'] === 'string' ? row['country'] : 'none',
      status: row['problem'] !== null && random.percent(50) ? 'problem' : status,
      visible: String(row['visible']),
      level: String(row['level']),
      group: String(row['group']),
    };
    return Object.fromEntries(Object.entries(all).filter(() => random.percent(40)));
  });
  return [...one, ...several];
}

const wrongFilters: readonly (readonly [query: string, field: string])[] = [
  ['protocol=smtp', 'protocol'],
  ['protocol=', 'protocol'],
  ['protocol=Trojan', 'protocol'],
  ['country=hk', 'country'],
  ['country=HKG', 'country'],
  ['country=', 'country'],
  ['status=gone', 'status'],
  ['status=carrier_down', 'status'],
  ['visible=1', 'visible'],
  ['visible=', 'visible'],
  ['level=-1', 'level'],
  ['level=1.5', 'level'],
  ['level=65536', 'level'],
  ['level=01', 'level'],
  ['level=', 'level'],
  ['group=all', 'group'],
  ['group=1e3', 'group'],
  ['level=1&level=2', 'level'],
  ['q=a&q=b', 'q'],
  [`q=${'x'.repeat(256)}`, 'q'],
  ['colour=red', 'colour'],
  ['level=1&status=gone', 'status'],
];

/** What each of them gets, by the address. */
const access: Readonly<Record<Caller, (module: 'nodes' | 'probes') => Question['judge'] | 'let in'>> = {
  nobody: () => refused(401, 'not_signed_in'),
  customer: () => refused(403, 'insufficient_scope'),
  banned: () => refused(403, 'account_banned'),
  operator: () => 'let in',
  nodes: (module) => (module === 'nodes' ? 'let in' : refused(403, 'insufficient_scope')),
  probes: (module) => (module === 'probes' ? 'let in' : refused(403, 'insufficient_scope')),
  neither: () => refused(403, 'insufficient_scope'),
};

/** Everything that is asked about one set of made-up data. */
function questionsFor(seed: (typeof seeds)[number]): {
  readonly tables: Tables;
  readonly questions: readonly Question[];
} {
  const tables = new Tables(makeDataset(seed, 'small'));
  const days = addOwnRows(tables, seed);
  const broken = new Map(brokenConfigs.map(([node, , settings]) => [String(node), settings]));
  const nodes = tables
    .of('node')
    .map((row): Row => {
      const settings = broken.get(text(row, 'id'));
      return settings === undefined ? row : { ...row, custom_config: settings };
    })
    .toSorted((a, b) => number(a, 'id') - number(b, 'id'));
  const php = readPhp();
  const clock = clockIn(zones[seed]);
  const expectedAt = new Map<number, Expected>();
  const at = (time: number): Expected => {
    const known = expectedAt.get(time) ?? new Expected(tables, time, php, clock);
    expectedAt.set(time, known);
    return known;
  };
  const rowsAt = (time: number) => nodes.map((row) => at(time).row(row));
  const now = rowsAt(moment);

  const ids = nodes.map((row) => number(row, 'id'));
  const filtered = (filters: Filters) =>
    withMeta(
      now.filter((row) => passes(row, filters)),
      { total_unfiltered: now.length },
    );
  const ask = (path: string, body: () => unknown, time = moment): Question => ({
    as: path.endsWith('/connectivity') ? 'probes' : 'nodes',
    path,
    at: time,
    judge: worked(body),
  });

  const values: readonly Question[] = [
    // the rate of a node can change with every hour, and there are days on which one of them is left out
    ...[...Array.from({ length: 24 }, (_, hour) => moment + hour * 3600), clockChange - 1, clockChange].map((time) =>
      ask(list, () => withMeta(rowsAt(time), { total_unfiltered: nodes.length }), time),
    ),
    ...filtersFor(now, new Random(seed, 'filters')).map((filters) => ask(pathOf(filters), () => filtered(filters))),
    ...[-21, -20, -10, 0, 1, 59, 60, 61, 89, 90, 120, 160, 179, 180, 181, 420, 580, 600, 86_400].map((later) =>
      ask(statusList, () => withMeta(nodes.map((row) => at(moment + later).status(row))), moment + later),
    ),
    ...nodes.map((row) => ask(`${list}/${text(row, 'id')}`, () => ({ data: at(moment).node(row) }))),
    ...[
      ...ids.map((id) => [id, moment] as const),
      ...[6, 7, 558, 560, 564, 568, 569].map((id) => [id, moment + 433] as const),
      ...[-21, -20, -10, 20, 50].map((later) => [575, moment + later] as const),
      ...[568, 569, 570].map((id) => [id, moment + 1] as const),
      [551, clockChange + 3600] as const,
    ].map(([id, time]) => ask(`${list}/${id}/connectivity`, () => ({ data: at(time).connectivity(id) }), time)),
    ...[...days].map(([id, time]) =>
      ask(`${list}/${id}/connectivity`, () => ({ data: at(time).connectivity(id) }), time),
    ),
  ];

  const places = [
    { path: list, module: 'nodes', body: () => filtered({}) },
    { path: statusList, module: 'nodes', body: () => withMeta(nodes.map((row) => at(moment).status(row))) },
    { path: `${list}/552`, module: 'nodes', body: () => ({ data: at(moment).node(nodeBy(nodes, 552)) }) },
    { path: `${list}/552/connectivity`, module: 'probes', body: () => ({ data: at(moment).connectivity(552) }) },
  ] as const;
  const callers: readonly Caller[] = ['nobody', 'customer', 'banned', 'operator', 'nodes', 'probes', 'neither'];
  const permissions = callers.flatMap((as) =>
    places.flatMap(({ path, module, body }): readonly Question[] => {
      const judge = access[as](module);
      const question = { as, path, at: moment };
      // whoever is refused learns nothing about what there is, or about how to ask
      const others = [`${path}?colour=red`, `${list}/987654${module === 'probes' ? '/connectivity' : ''}`];
      if (judge !== 'let in') return [path, ...others].map((other) => ({ ...question, path: other, judge }));
      return [
        { ...question, judge: worked(body) },
        // with a session nobody can be recognised, and without one the nodes cannot be read
        { ...question, away: true, judge: refused(503, 'unavailable') },
      ];
    }),
  );

  const heads = callers.flatMap((as) =>
    places.map(({ path, module }): Question => {
      const status = access[as](module) === 'let in' ? 200 : as === 'nobody' ? 401 : 403;
      return {
        ...{ as, path, at: moment, method: 'HEAD' },
        judge: (judge, { status: given, body }, where) => {
          judge.equal(status, given, `${where}: the status`);
          judge.equal(0, body.length, `${where}: the length of the answer`);
        },
      };
    }),
  );

  const wrong: readonly Question[] = [
    ...wrongFilters.map(([query, field]): Question => ({
      as: 'nodes',
      path: `${list}?${query}`,
      at: moment,
      judge: refused(422, 'validation_failed', field),
    })),
    // these addresses take no questions, and whoever asks one must not think that it counted
    ...(
      [
        ['nodes', '/status?status=offline', 'status'],
        ['nodes', '/552?fields=id', 'fields'],
        ['probes', '/552/connectivity?from=2026-01-01', 'from'],
      ] as const
    ).map(([as, path, field]): Question => ({
      as,
      path: list + path,
      at: moment,
      judge: refused(422, 'validation_failed', field),
    })),
    ...['/0', '/987654', '/599', '/9', '/9007199254740991'].flatMap((id): readonly Question[] => [
      { as: 'nodes', path: list + id, at: moment, judge: refused(404, 'not_found') },
      { as: 'probes', path: `${list}${id}/connectivity`, at: moment, judge: refused(404, 'not_found') },
    ]),
    ...['/-1', '/1.0', '/one', '/9007199254740992', '/99999999999999999999', '/01'].flatMap(
      (id): readonly Question[] => [
        { as: 'nodes', path: list + id, at: moment, judge: refused(422, 'validation_failed', 'id') },
        { as: 'probes', path: `${list}${id}/connectivity`, at: moment, judge: refused(422, 'validation_failed', 'id') },
      ],
    ),
  ];
  return { tables, questions: [...values, ...permissions, ...heads, ...wrong] };
}

function nodeBy(nodes: readonly Row[], id: number): Row {
  const found = nodes.find((row) => number(row, 'id') === id);
  if (!found) throw new Error(`the made-up data has no node ${id}`);
  return found;
}

/** Looks for secrets in everything that came out. It says which kind was found and where, and never the text. */
function findSecrets(
  judge: Judge,
  tables: Tables,
  places: readonly (readonly [where: string, text: string])[],
): number {
  let found = 0;
  const keys = [...derivedKeys(tables.dataset())];
  for (const [where, text] of places) {
    const kinds = canaries.filter((canary) => text.includes(canary.text)).map(({ kind }) => kind);
    if (keys.some((key) => text.includes(key))) kinds.push('Shadowsocks 2022 key of a customer');
    found += kinds.length;
    judge.holds(kinds.length === 0, `${where}: a secret got out (${kinds.join(', ')})`);
  }
  return found;
}

/** How many statements the list and the status took, for the question whether more nodes need more of them. */
interface Cost {
  readonly nodes: number;
  readonly list: number;
  readonly status: number;
}
const costOf = (asks: readonly Ask[], answers: readonly Answer[], nodes: number): Cost => {
  const statementsFor = (path: string): number =>
    answers[asks.findIndex((ask) => ask.path === path && ask.as === 'nodes')]?.statements ?? 0;
  return { nodes, list: statementsFor(list), status: statementsFor(statusList) };
};

async function checkSeed(seed: (typeof seeds)[number]) {
  const { tables, questions } = questionsFor(seed);
  const { answers, logged } = await askPanel(tables, questions, zones[seed]);
  const judge = new Judge();
  const places = questions.map(({ as, path, method, at, away }, index) => {
    const when = at === moment ? '' : ` at +${at - moment} s`;
    return `seed ${seed}, ${as} asks ${method ? `${method} ` : ''}${path.slice(0, 90)}${when}${away ? ' without a database' : ''} (${index})`;
  });
  questions.forEach((question, index) => {
    const answer = answers[index];
    if (answer) question.judge(judge, answer, places[index] ?? '');
  });
  const secrets = new Judge();
  const found = findSecrets(secrets, tables, [
    ...answers.map(({ head, body }, index) => [places[index] ?? '', head + body] as const),
    [`seed ${seed}, the log`, logged],
  ]);
  // a log that holds nothing proves nothing
  secrets.holds(logged.includes('rounds of the probes cannot be read'), `seed ${seed}: the log is not complete`);
  return { judge, secrets, found, cost: costOf(questions, answers, tables.of('node').length) };
}

/** What PHP said once about more than 2,000 names and some made-up days, against what the panel says now. */
async function checkPhp() {
  const tables = new Tables(makeDataset(1, 'small'));
  const [usual] = tables.of('node');
  const names = [...readPhp().countries];
  const days = histories();
  tables.replace(
    'node',
    names.map(([name], index) => ({
      ...usual,
      id: String(index + 1),
      name,
      password: `canary-node-password-${index}`,
      node_heartbeat: String(moment),
    })),
  );
  for (const [table, rows] of [
    ['tcp_probe', days.map((day) => day.probe)],
    ['tcp_probe_target', days.flatMap((day) => day.targets)],
    ['tcp_probe_round', days.flatMap((day) => day.rounds).map((row, index) => ({ id: String(index + 1), ...row }))],
  ] as const) {
    tables.replace(table, rows);
  }
  const asks: readonly Ask[] = [
    { as: 'nodes', path: list, at: moment },
    { as: 'nodes', path: statusList, at: moment },
    ...days.flatMap(({ at, probe }): readonly Ask[] => [
      { as: 'nodes', path: statusList, at },
      { as: 'probes', path: `${list}/${text(probe, 'node_id')}/connectivity`, at },
    ]),
  ];
  const { answers } = await askPanel(tables, asks, zones[1]);
  const [all, , ...others] = answers;
  const regions = new Judge();
  const rows = all ? object(bodyOf(all), 'the list')['data'] : undefined;
  names.forEach(([name, code], index) => {
    const row: unknown = Array.isArray(rows) ? rows[index] : undefined;
    const given = isObject(row) ? `${String(row['country'])} ${String(row['country_source'])}` : 'nothing';
    regions.equal(
      code === 'OTHER' ? 'null null' : `${code} recognised`,
      given,
      `the country of ${JSON.stringify(name)}`,
    );
  });
  const old = new Judge();
  compareHistories(
    old,
    days,
    days.map((_, index) => ({ list: bodyOfOne(others[2 * index]), one: bodyOfOne(others[2 * index + 1]) })),
  );
  return { regions, old, cost: costOf(asks, answers, names.length) };
}
const bodyOfOne = (answer: Answer | undefined): unknown => (answer ? bodyOf(answer) : undefined);

const check: Check = {
  name: 'nodes-api',
  goal: 'the operator can read every node with its true state, nobody else can, and no secret gets out',
  needs: [],
  heavy: true,
  async run() {
    const [php, ...own] = await Promise.all([checkPhp(), ...seeds.map((seed) => checkSeed(seed))]);
    const cost = new Judge();
    for (const { cost: small } of own) {
      const words = (what: 'list' | 'status') =>
        `${what}: ${small[what]} statements for ${small.nodes} nodes, ${php.cost[what]} for ${php.cost.nodes}`;
      for (const what of ['list', 'status'] as const) {
        cost.holds(small[what] === php.cost[what] && small[what] > 0, words(what));
      }
    }
    const sum = (judges: readonly Judge[]) => {
      const passed = judges.reduce((total, judge) => total + judge.passed, 0);
      return { passed, total: judges.reduce((total, judge) => total + judge.total, 0) };
    };
    const secrets = own.map((one) => one.secrets);
    const judges = [...secrets, ...own.map((one) => one.judge), php.regions, php.old, cost];
    const of = (judge: readonly Judge[]): string => `${sum(judge).passed} of ${sum(judge).total}`;
    return {
      ...sum(judges),
      differences: judges.flatMap((judge) => judge.differences),
      counts: [
        ...own.map(({ judge }, index) => `seed ${seeds[index] ?? ''}: ${of([judge])} values and refusals`),
        `countries as PHP recognises them: ${of([php.regions])}; days of measurements as PHP shows them: ${of([php.old])} values`,
        `places without a secret: ${of(secrets)}, secrets found: ${own.reduce((total, { found }) => total + found, 0)}`,
        `statements for ${php.cost.nodes} nodes: ${php.cost.list} for the list, ${php.cost.status} for the status`,
      ],
    };
  },
};
export default check;
