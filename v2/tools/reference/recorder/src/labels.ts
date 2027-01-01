import { zones } from '@panel/dataset';
import type { Dataset } from '@panel/db/tools';
import { host, key, rowsOf } from './case.ts';
import type { Recording } from './recording.ts';
import { required } from './required.ts';

// Whether a recording shows what its line `shows` says. A name in that line comes from the case, so it only says what
// somebody wanted to show. Where the recording itself can tell, a rule here looks: at what was asked, at what came
// back, at the rows that changed, and at the row of the data that the request is about.

type Row = Readonly<Record<string, string | null>>;
type Asked = Extract<Recording, { readonly request: unknown }>;

/** The rows of a dataset that a request can be about, by number. */
export interface Facts {
  readonly nodes: ReadonlyMap<string, Row>;
  readonly customers: ReadonlyMap<string, Row>;
}

export function factsOf(dataset: Dataset): Facts {
  const byNumber = (table: string): Map<string, Row> =>
    new Map(rowsOf(dataset, table).map((row) => [row['id'] ?? '', row]));
  return { nodes: byNumber('node'), customers: byNumber('user') };
}

type Rule = (one: Asked, facts: Facts) => boolean;

const pathOf = ({ request }: Asked): string => request.target.replace(/\?.*$/, '');
const queryOf = (one: Asked): string => one.request.target.slice(pathOf(one).length);
/** The value of the last `name=` in the query, which is the one that counts. */
const inQuery = (one: Asked, name: string): string | undefined => {
  const found = [...queryOf(one).matchAll(new RegExp(`[?&]${name}=([^&]*)`, 'g'))].at(-1)?.[1];
  return found === undefined ? undefined : decodeURIComponent(found);
};
const headerOf = (one: Asked, name: string): string | undefined =>
  one.request.headers.find((header) => header.name === name)?.value;
const answered = ({ answer }: Asked, name: string): string | undefined =>
  answer.headers.find((header) => header.name === name)?.value;

const route =
  (method: string, path: RegExp): Rule =>
  (one) =>
    one.request.method === method && path.test(pathOf(one));
const status =
  (wanted: number): Rule =>
  ({ answer }) =>
    answer.status === wanted;
const both =
  (...rules: readonly Rule[]): Rule =>
  (one, facts) =>
    rules.every((rule) => rule(one, facts));
const config =
  (name: string, json: string | undefined): Rule =>
  (one) =>
    one.config[name] === json;

/** The table `config` does not have this setting. */
const noRow =
  (name: string): Rule =>
  (one) =>
    one.settings[name] === null;

/** The node that a request is about. */
const node =
  (test: (row: Row) => boolean): Rule =>
  (one, { nodes }) => {
    const row = nodes.get(/\/nodes\/0*(\d+)\//.exec(pathOf(one))?.[1] ?? inQuery(one, 'node_id') ?? '');
    return row !== undefined && test(row);
  };
const settings = (pattern: RegExp): Rule => node((row) => pattern.test(row['custom_config'] ?? ''));

const bodyText = ({ request }: Asked): string => request.body.toString();
function parsed(one: Asked): unknown {
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(one.request.body));
  } catch {
    return undefined;
  }
}
const inBody =
  (pattern: RegExp): Rule =>
  (one) =>
    pattern.test(bodyText(one));
/** The customers that a report names, each as often as it does. */
function named(one: Asked): readonly string[] {
  const whole = parsed(one);
  const data: unknown = typeof whole === 'object' && whole !== null ? Reflect.get(whole, 'data') : undefined;
  return (Array.isArray(data) ? data : []).flatMap((entry: unknown) =>
    typeof entry === 'object' && entry !== null && 'user_id' in entry ? [String(entry.user_id)] : [],
  );
}

const refused: Rule = ({ answer, changes }) => changes.length === 0 && answer.body.toString().startsWith('{"ret":0');
const known = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];
const hourOf = ({ clock, zone }: Asked): number => Math.floor(clock / 3600 + zones[zone]) % 24;

/** By name of required.ts. */
const rules: Readonly<Record<string, Rule>> = {
  'route-node-info': route('GET', /^\/mod_mu\/nodes\/\d+\/info$/),
  'route-probe-config': route('GET', /^\/mod_mu\/nodes\/\d+\/tcp-probe$/),
  'route-probe-report': route('POST', /^\/mod_mu\/nodes\/\d+\/tcp-probe$/),
  'route-users': route('GET', /^\/mod_mu\/users$/),
  'route-traffic': route('POST', /^\/mod_mu\/users\/traffic$/),
  'route-alive-ip': route('POST', /^\/mod_mu\/users\/aliveip$/),
  'route-detect-log': route('POST', /^\/mod_mu\/users\/detectlog$/),
  'route-detect-rules': route('GET', /^\/mod_mu\/func\/detect_rules$/),
  'route-ping': route('GET', /^\/mod_mu\/func\/ping$/),

  'key-right': both(status(200), (one) => inQuery(one, 'key') === key),
  'key-wrong': both(status(401), (one) => ![undefined, key].includes(inQuery(one, 'key'))),
  'key-with-markup': both(
    status(401),
    (one) => inQuery(one, 'key') === key,
    ({ counts = [] }) => counts.some(({ of, value }) => of === 'key' && value === key),
  ),
  'key-missing': both(status(401), (one) => !/[?&]key[=[]/.test(queryOf(one))),
  'key-list': (one) => queryOf(one).includes('key[]='),
  'host-wrong': both(status(401), (one) => headerOf(one, 'Host') !== host),
  'webapi-off': both(status(401), config('webAPI', 'false')),
  'node-ip-checked': (one) => one.config['checkNodeIp'] !== 'false',
  'node-ip-free': both(status(200), config('checkNodeIp', 'false')),
  'node-ip-hidden': both(status(200), ({ client }, { nodes }) =>
    [...nodes.values()].some(
      ({ type, ipv4, ipv6 }) => type === '0' && [ipv4, ipv6].includes(client) && !['127.0.0.1', '::1'].includes(client),
    ),
  ),
  'forwarded-headers': (one) => ![undefined, one.client].includes(headerOf(one, 'X-Forwarded-For')),
  'key-and-address-wrong': both(
    status(401),
    (one, { nodes }) =>
      inQuery(one, 'key') !== key && ![...nodes.values()].some(({ ipv4, ipv6 }) => [ipv4, ipv6].includes(one.client)),
  ),
  limit: ({ counts }) => counts !== undefined,

  'node-missing': (one, facts) => !node(() => true)(one, facts),
  'node-hidden': node((row) => row['type'] === '0'),
  'node-out-of-bandwidth': node(
    ({ node_bandwidth: used, node_bandwidth_limit: limit }) => limit !== '0' && BigInt(used ?? 0) >= BigInt(limit ?? 0),
  ),
  'node-id-missing': (one) => inQuery(one, 'node_id') === undefined && !/\/nodes\/[^/]/.test(pathOf(one)),
  'node-id-not-a-number': (one) =>
    !/^\d+$/.test(inQuery(one, 'node_id') ?? /\/nodes\/([^/]*)/.exec(pathOf(one))?.[1] ?? ''),
  'node-id-1abc': (one) => /[/=]1abc(\/|$)/.test(one.request.target),

  'kind-unknown': node(({ sort }) => !Object.hasOwn(required, `kind-${sort ?? ''}`)),
  'type-unknown': node(({ type }) => !['0', '1'].includes(type ?? '')),
  'reality-with-options': settings(/"security":"reality".*"private_key"/),
  'reality-without-options': settings(/^(?!.*reality-opts).*"security":"reality"/),
  'custom-config-empty': settings(/^(\{\}|\[\]|null)$/),
  'custom-config-broken': settings(/:\d+\.[,}]/),
  'custom-config-scalar': settings(/^(\d+|".*"|true)$/),
  'custom-config-nested': settings(/\{"\w+":\{"\w+":\{/),
  'custom-config-empty-parts': settings(/\{\}.*\[\]/),
  'custom-config-numbers': settings(/:\d+\.0+[,}]/),
  'custom-config-characters': settings(/(?=.*\/)(?=.*\\")(?=.*[\u4e00-\u9fff])/),

  'keep-connect-on': config('keep_connect', 'true'),
  'keep-connect-off': config('keep_connect', undefined),
  'group-and-level-0': node((row) => row['node_class'] === '0' && row['node_group'] === '0'),
  'group-and-level-others': node((row) => row['node_class'] !== '0' || row['node_group'] !== '0'),
  'ss2022-aes-128-gcm': settings(/2022-blake3-aes-128-gcm/),
  'ss2022-aes-256-gcm': settings(/2022-blake3-aes-256-gcm/),
  'ss2022-chacha8-poly1305': settings(/2022-blake3-chacha8-poly1305/),
  'ss2022-chacha12-poly1305': settings(/2022-blake3-chacha12-poly1305/),
  'ss2022-chacha20-poly1305': settings(/2022-blake3-chacha20-poly1305/),
  'ss2022-no-key': both(
    node((row) => row['sort'] === '1'),
    settings(/"method":"(?!2022)/),
  ),
  'probe-groups': (one) => pathOf(one).endsWith('/tcp-probe'),

  'etag-first': both(
    status(200),
    (one) => answered(one, 'ETag') !== undefined && headerOf(one, 'If-None-Match') === undefined,
  ),
  'etag-same': both(status(304), (one) => headerOf(one, 'If-None-Match') !== undefined),
  'etag-wrong': both(status(200), (one) => headerOf(one, 'If-None-Match') !== undefined),
  'etag-several': (one) => headerOf(one, 'If-None-Match')?.includes(',') === true,
  head: ({ request, answer }) => request.method === 'HEAD' && answer.body.length === 0,
  'trailing-slash': (one) => pathOf(one).endsWith('/'),
  'method-unknown': both(status(405), ({ request }) => !known.includes(request.method)),
  'method-wrong': both(status(405), ({ request }) => known.includes(request.method)),

  'body-empty': ({ request }) => request.method === 'POST' && request.body.length === 0,
  'body-not-json': (one) => one.request.body.length > 0 && parsed(one) === undefined,
  'body-other-shape': (one) => parsed(one) !== undefined,
  'body-numbers-as-text': inBody(/"(user_id|list_id|u|d)":"/),
  'body-fractions': inBody(/:-?\d+(\.\d+|e\d+)/),
  'body-negative': inBody(/:-\d/),
  'body-unknown-customer': (one, { customers }) => named(one).some((id) => !customers.has(id)),
  'body-same-customer-twice': (one) => new Set(named(one)).size < named(one).length,
  'body-empty-list': inBody(/"(data|results)":\[\]/),
  'body-500-entries': (one) => named(one).length === 500,
  'report-longer': both(status(200), ({ request }) => request.body.length > 32_768),

  'rate-with-decimals': node((row) => !row['traffic_rate']?.endsWith('.00')),
  'dynamic-rate-curve': node((row) => row['is_dynamic_rate'] === '1' && row['dynamic_rate_type'] === '0'),
  'dynamic-rate-line': node((row) => row['is_dynamic_rate'] === '1' && row['dynamic_rate_type'] === '1'),
  'report-inserts': ({ changes }) => changes.some(({ before }) => before === undefined),
  'report-updates': ({ changes }) => changes.length > 0 && changes.every(({ before, after }) => before && after),
  'zone-shanghai': ({ zone }) => zone === 'Asia/Shanghai',
  'zone-utc': ({ zone }) => zone === 'UTC',
  'error-500': status(500),

  'sub-host-wrong': both(refused, (one) => headerOf(one, 'Host') !== host),
  'sub-format-unknown': refused,
  'sub-format-json': both(refused, (one) => pathOf(one).endsWith('/json')),
  'sub-format-missing': status(404),
  'sub-token-missing': status(404),
  'sub-token-unknown': refused,
  'sub-token-of-nobody': refused,
  'sub-token-banned': refused,
  'sub-trailing-slash': both(status(404), (one) => pathOf(one).endsWith('/')),
  'sub-head': ({ request, answer }) => request.method === 'HEAD' && answer.body.length === 0,
  'sub-methods': status(405),
  'sub-off': both(refused, config('Subscribe', 'false')),
  'sub-limit-off': config('enable_rate_limit', 'false'),
  'sub-log-on': ({ changes }) => changes.some(({ table, before }) => table === 'subscribe_log' && before === undefined),
  'sub-log-off': ({ changes }) => changes.length === 0,
  'sub-log-no-row': both(noRow('subscribe_log'), ({ changes }) => changes.length === 0),
  'sub-log-refused': refused,
  'sub-notify-no-row': both(
    noRow('notify_new_subscribe'),
    ({ changes }) => changes.length === 1 && changes[0]?.table === 'subscribe_log',
  ),
};

/** Rules for many names that are built alike. */
const families: readonly (readonly [name: RegExp, rule: (part: string) => Rule])[] = [
  [/^kind-(\d+)$/, (kind) => node((row) => row['sort'] === kind)],
  [/^hour-(\d+)$/, (hour) => (one) => hourOf(one) === Number(hour)],
  [/^(clash|stash|cmfa|calsh-hako|surge)-/, (format) => (one) => pathOf(one).endsWith(`/${format}`)],
];

/** The rule for a name of required.ts, if a recording can tell by itself. */
export function ruleFor(show: string): Rule | undefined {
  if (Object.hasOwn(rules, show)) return rules[show];
  for (const [name, rule] of families) {
    const [, part] = name.exec(show) ?? [];
    if (part !== undefined) return rule(part);
  }
  return undefined;
}

/** The names of rules that belong to no name of required.ts, for a test. */
export const ruleNames = Object.keys(rules);

/** Of what a recording says that it shows: what is not true. */
export const falseShows = (one: Recording, facts: Facts): readonly string[] =>
  'job' in one ? [] : one.shows.filter((show) => ruleFor(show)?.(one, facts) === false);
