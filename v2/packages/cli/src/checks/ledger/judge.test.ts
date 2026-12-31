import { expect, test } from 'vitest';
import { brief, judge, table, type Judgement, type OldCode } from './judge.ts';
import { closedRows, columns, foundKinds } from './ledger.ts';

const old: OldCode = {
  route: [
    { key: 'GET /a', at: 'routes.php:1' },
    { key: 'GET /b', at: 'routes.php:2', commentedOut: true },
  ],
  setting: [{ key: 'name', at: 'settings.json:1' }],
  config: [],
  email: [],
  'email-part': [],
  page: [],
  command: [],
  subcommand: [],
  job: [],
};
const repository: Readonly<Record<string, readonly string[]>> = {
  'routes.php': ['a', 'b', ''],
  'settings.json': ['name'],
  'v2/apps/api/a.ts': ['a'],
};
const world = { lines: (path: string) => repository[path], checks: ['ledger', 'recordings'] };

const heading = columns.join('\t');
const a = 'route\tGET /a\tPage a\troutes.php:1\tM6\trebuild\t\t\topen';
const b = 'route\tGET /b\tPage b\troutes.php:2\tM6\tnot applicable\t\tledger\tclosed';
const name = 'setting\tname\tThe name\tsettings.json:1\tM9\trebuild\t\t\topen';
const effect = 'effect\tmail\tSends a mail\troutes.php:2\tM10\trebuild\t\t\topen';

function run(change: { route?: string[]; setting?: string[]; effect?: string[] } = {}): Judgement {
  const files = { route: [a, b], setting: [name], effect: [effect], ...change };
  const empty = foundKinds.filter((kind) => kind !== 'effect').map((kind) => ({ name: `${kind}.tsv`, text: '' }));
  return judge(
    [
      ...empty.map(({ name }) => ({ name, text: `${heading}\n` })),
      ...Object.entries(files).map(([kind, rows]) => ({
        name: `${kind}.tsv`,
        text: [heading, ...rows].map((line) => `${line}\n`).join(''),
      })),
    ],
    old,
    world,
  );
}
const problems = ({ missing, unknown, malformed }: Judgement): string[] => [...missing, ...unknown, ...malformed];

test('a complete ledger passes', () => {
  const result = run();
  expect(problems(result)).toEqual([]);
  expect(result).toMatchObject({ passed: 4, total: 4 });
});

test('names what has no row', () => {
  const result = run({ route: [b], setting: [] });
  expect(result.missing).toEqual([
    'route "GET /a" (routes.php:1) has no row in v2/docs/ledger/route.tsv',
    'setting "name" (settings.json:1) has no row in v2/docs/ledger/setting.tsv',
  ]);
  expect(result).toMatchObject({ passed: 2, total: 4 });
});

test('names rows for things that do not exist', () => {
  expect(run({ setting: [name, name.replaceAll('name', 'none')] }).unknown[0]).toBe(
    'setting.tsv:3: setting "none": the old code has no such thing',
  );
  for (const place of ['routes.php:3', 'routes.php:99', 'gone.php', 'v2/apps/api/a.ts:1']) {
    expect(run({ effect: [effect.replace('routes.php:2', place)] }).unknown).toHaveLength(1);
  }
  const closed = (code: string, check: string): string => a.replace('\t\t\topen', `\t${code}\t${check}\tclosed`);
  expect(run({ route: [closed('v2/apps/api/a.ts', 'recordings sub, ledger'), b] })).toMatchObject({ passed: 4 });
  expect(run({ route: [closed('v2/gone.ts', 'magic'), b] }).unknown).toEqual([
    'route.tsv:2: route "GET /a": new_code "v2/gone.ts" is not a file in v2/',
    'route.tsv:2: route "GET /a": there is no check "magic"',
  ]);
});

test('names rows that are not filled in as they should be', () => {
  const said = (text: string, change: Parameters<typeof run>[0]): void => {
    expect(problems(run(change)).join('\n')).toContain(text);
  };
  said('it is closed without a check', { route: [a.replace('open', 'closed'), b] });
  said('it is closed without new_code', { route: [a.replace('\topen', 'ledger\tclosed'), b] });
  said('area "M3" is not one of', { route: [a.replace('M6', 'M3'), b] });
  said('decision "later" is not one of', { route: [a.replace('rebuild', 'later'), b] });
  said('status "done" is not one of', { route: [a.replace('open', 'done'), b] });
  said('new_code is filled', { setting: [name.replace('rebuild\t', 'drop\tv2/apps/api/a.ts')] });
  said('the description is not in English', { setting: [name.replace('The name', '名称')] });
  said('starts or ends with a space', { setting: [name.replace('The name', 'The name ')] });
  said('but it is at routes.php:1', { route: [a.replace('php:1', 'php:2'), b] });
  said('it has a second row', { route: [a, a, b] });
  said('it is not in order', { route: [b, a] });
  said('8 columns instead of 9', { route: [a.replace('\topen', ''), b] });
  said('does not belong in this file', { effect: [effect.replace('effect', 'mail')] });
  said('the route is not commented out', { route: [a.replace('rebuild', 'not applicable'), b] });
  said('the route is commented out', { route: [a, b.replace('not applicable', 'rebuild')] });
});

test('a file that is missing, unknown or without its first line is a problem', () => {
  const only = (file: string, text: string): string => judge([{ name: file, text }], old, world).malformed.join('\n');
  expect(only('other.tsv', '')).toContain('other.tsv: there is no such kind of row');
  expect(only('other.tsv', '')).toContain('effect.tsv: this file is missing');
  expect(only('route.tsv', `${a}\n`)).toContain('route.tsv:1: the first line does not name the columns');
  expect(only('route.tsv', `${heading}\n${a}`)).toContain('route.tsv: the last line does not end');
});

test('counts the rows', () => {
  const { rows } = run();
  expect(brief(rows)).toContain('open 3, closed 1; M1 0, M2 0');
  expect(table(rows).split('\n').at(-1)).toMatch(/^all +2 +1 .* 4 +1$/);
  expect(closedRows([{ name: 'route.tsv', text: `${heading}\n${a}\n${b}\n` }])).toBe('1 of 2');
  expect(() => closedRows([])).toThrow('there are no rows');
});
