import { array, isObject, number as numberIn, object, parseJson, string, type JsonObject } from '../../lib/json.ts';
import { groups, harmless, webAddress } from './harmless.ts';
import { minutesBetween } from './histories.ts';
import { number, text, type Row, type Tables } from './rows.ts';
import type { ZoneClock } from './zone.ts';

// What the panel has to answer, worked out from the rows alone. Nothing here may come from the code that is checked.

const carriers = ['telecom', 'unicom', 'mobile'] as const;
type Carrier = (typeof carriers)[number];
const colours = { green: 'ok', yellow: 'slow', red: 'down', gray: 'unknown' } as const;
type Colour = keyof typeof colours;
const isColour = (value: unknown): value is Colour => typeof value === 'string' && Object.hasOwn(colours, value);

const minute = 60;
/** So far ahead may the clock of a node be: what it reports then counts at once, and what is later does not. */
const ahead = 30;

/** Of a text that is not plainly an address on the web nobody can be sure what in it is the host. */
function hostIn(text: string): string | undefined {
  const scheme = ['http://', 'https://'].find((one) => text.startsWith(one));
  if (scheme === undefined) return undefined;
  const [host = ''] = text.slice(scheme.length).split(/[/?#]/);
  return /^([A-Za-z0-9_.-]+|\[[0-9A-Fa-f:.]+\])(:[0-9]{1,5})?$/.test(host) ? host : undefined;
}

function shown(value: unknown, place: string): unknown {
  const isKnown = harmless.has(place) || groups.has(place) || place === webAddress;
  if (!isKnown) return { hidden: true };
  if (Array.isArray(value)) return value.map((item: unknown) => shown(item, place));
  if (isObject(value)) {
    return shownIn(value, `${place}/`);
  }
  if (value === null) return null;
  if (place === webAddress) {
    const host = typeof value === 'string' ? hostIn(value) : undefined;
    return host === undefined ? { hidden: true } : { hidden: true, host };
  }
  if (groups.has(place)) return { hidden: true };
  if (typeof value === 'number') return Number.isFinite(value) ? value : { hidden: true };
  return typeof value === 'string' || typeof value === 'boolean' ? value : { hidden: true };
}

/** Nothing is called `__proto__`, so whoever writes it wants something else, and it is as if it were not there. */
const shownIn = (settings: JsonObject, before: string): JsonObject =>
  Object.fromEntries(
    Object.entries(settings)
      .filter(([name]) => name !== '__proto__')
      .map(([name, value]) => [name, shown(value, before + name)]),
  );

/** What PHP does not take for JSON, though JavaScript or the database does, and the other way round. */
const unreadable = (config: string): boolean => {
  if (/\d\.[,}\]]/.test(config) || config.split('{').length > 512) return true;
  try {
    parseJson(config);
    return false;
  } catch {
    return true;
  }
};

function settingsOf(config: string): JsonObject {
  const nothing = (config_problem: string) => ({ config: null, config_problem });
  if (config.trim() === '') return nothing('empty');
  if (unreadable(config)) return nothing('unreadable');
  const settings = parseJson(config);
  if (Array.isArray(settings)) return nothing('list');
  if (!isObject(settings)) return nothing('single_value');
  return {
    config: shownIn(settings, ''),
    config_problem: null,
  };
}

/** What only PHP can say: it was asked once, and php.ts reads its answers. */
export interface FromPhp {
  /** In which country the old panel puts a name: a code of two letters, or OTHER. */
  readonly countries: ReadonlyMap<string, string>;
  /** The rates of the 24 hours, by the kind of the curve and the settings as they are stored. */
  readonly rates: ReadonlyMap<string, readonly unknown[]>;
}

function rateOf(row: Row, hour: number, { rates }: FromPhp): JsonObject {
  const value = number(row, 'traffic_rate');
  const isMoving = number(row, 'is_dynamic_rate') !== 0;
  const type = number(row, 'dynamic_rate_type');
  let stored: unknown;
  try {
    stored = parseJson(text(row, 'dynamic_rate_config'));
  } catch {
    stored = undefined;
  }
  const settings = isObject(stored) && Object.keys(stored).length > 0 ? stored : undefined;
  return {
    mode: isMoving ? 'dynamic' : 'fixed',
    value,
    now: isMoving ? rates.get(`${type} ${text(row, 'dynamic_rate_config')}`)?.[hour] : value,
    dynamic: settings ? movesBy(settings, isMoving, type === 1 ? 'linear' : 'logistic') : null,
  };
}

function movesBy(settings: JsonObject, isMoving: boolean, curve: string): JsonObject | null {
  const [max = 0, max_hour = 0, min = 0, min_hour = 0] = ['max_rate', 'max_rate_time', 'min_rate', 'min_rate_time'].map(
    (name) => Number(settings[name] ?? 0),
  );
  if (![max, max_hour, min, min_hour].every(Number.isFinite)) return null;
  const hours = [Math.trunc(min_hour), Math.trunc(max_hour)] as const;
  const isAccepted = Math.min(max, min) >= 0 && Math.max(max, min) <= 999 && hours[0] <= hours[1];
  return {
    in_use: isMoving && isAccepted && hours[0] >= 0 && hours[1] <= 24,
    curve,
    max,
    max_hour: hours[1],
    min,
    min_hour: hours[0],
  };
}

const protocols: Readonly<Record<string, string>> = {
  0: 'shadowsocks',
  1: 'shadowsocks_2022',
  2: 'tuic',
  3: 'wireguard',
  11: 'vmess',
  12: 'vless',
  14: 'trojan',
  15: 'hysteria2',
};

interface State {
  readonly raw: Colour;
  readonly status: Colour;
  readonly success: number;
  readonly attempts: number;
  readonly latency: number | null;
  /** How long it speaks for. */
  readonly seconds: number;
}
interface Result {
  readonly target: number;
  readonly carrier: string;
  /** Null for an attempt that failed. */
  readonly latencies: readonly (number | null)[];
}
interface Round {
  readonly at: number;
  /** Whether it says something about the carriers, be it that there is nothing to say. */
  readonly isReadable: boolean;
  readonly states: Readonly<Partial<Record<Carrier, State>>>;
  readonly results: readonly Result[];
}

/** A number that there can be, or else whatever it belongs to says nothing. */
function count(value: unknown, what: string): number {
  const given = numberIn(value, what);
  if (given < 0) throw new RangeError(`${what} is below 0`);
  return given;
}
const latencyIn = (value: unknown): number | null => (value === null ? null : count(value, 'latency_ms'));

function stateOf(value: unknown): State {
  const { raw, status, success, attempts, latency_ms, interval_seconds = 60 } = object(value, 'a state');
  if (!isColour(raw) || !isColour(status)) throw new TypeError('a state has no such colour');
  const state = {
    raw,
    status,
    success: count(success, 'success'),
    attempts: count(attempts, 'attempts'),
    latency: latencyIn(latency_ms),
    seconds: count(interval_seconds, 'interval_seconds'),
  };
  if (state.success > state.attempts) throw new RangeError('more worked than was tried');
  return state;
}

/** An attempt took some time, or there is a reason why it failed: one of the two and never both. */
function sampleOf(value: unknown): number | null {
  const sample = object(value, 'a sample');
  const latency = latencyIn(sample['latency_ms']);
  const isFailure = ['timeout', 'refused', 'unreachable', 'other'].includes(String(sample['error']));
  if (latency === null ? !isFailure : sample['error'] !== null) throw new TypeError('a sample says both or nothing');
  return latency;
}

function resultOf(value: unknown): Result {
  const result = object(value, 'a result');
  return {
    target: numberIn(result['target_id'], 'target_id'),
    carrier: string(result['carrier'], 'carrier'),
    latencies: array(result['samples'], 'samples').map(sampleOf),
  };
}

/** What can be read, or undefined. */
function readable<T>(read: () => T): T | undefined {
  try {
    return read();
  } catch {
    return undefined;
  }
}

/** Each part of it stands by itself: what is broken says nothing, and takes nothing else with it. */
function roundOf(row: Row): Round {
  const states = readable(() => object(parseJson(text(row, 'states')), 'the states'));
  const results = readable(() => array(parseJson(text(row, 'results')), 'the results'));
  return {
    at: number(row, 'measured_at'),
    isReadable: states !== undefined,
    states: Object.fromEntries(
      carriers.flatMap((carrier) => {
        const state = readable(() => stateOf(states?.[carrier]));
        return state ? [[carrier, state]] : [];
      }),
    ),
    results: (results ?? []).flatMap((one) => readable(() => resultOf(one)) ?? []),
  };
}

/** Half is rounded up. In whole numbers, so that it is exact: `part` of `whole`, in percent, with so many digits. */
function percent(part: number, whole: number, digits: number): number {
  const scale = 10 ** digits;
  return Math.floor((part * 200 * scale + whole) / (2 * whole)) / scale;
}

/** The middle of some numbers, with two digits; half is up, and what was meant as a half is taken for one. */
function middle(values: readonly number[]): number | null {
  const sorted = values.toSorted((a, b) => a - b);
  const half = sorted.length / 2;
  const [low, high] = [sorted[Math.ceil(half) - 1], sorted[Math.floor(half)]];
  if (low === undefined || high === undefined) return null;
  const value = (low + high) / 2;
  const below = Math.floor(value * 100 + 1e-7);
  return (value >= (below + 0.5) / 100 ? below + 1 : below) / 100;
}

/** What one round says about a line, and how long it speaks for. */
interface Said {
  readonly colour: Colour;
  readonly success: number;
  readonly attempts: number;
  readonly seconds: number;
}

/** A minute that a round speaks for, or a part of it. */
interface Measured {
  readonly said: Said;
  readonly seconds: number;
}

interface Trouble {
  readonly carrier: Carrier;
  readonly state: 'down' | 'slow';
  readonly from: number;
  readonly to: number | null;
  readonly is_end_known: boolean;
}

/**
 * When a carrier was down or slow. What a round said of it holds until three times the time between two rounds have
 * passed, and what the next one said that measured it counts only if it came by then. `fresh` still counts at the
 * moment.
 */
function troublesOf(carrier: Carrier, rounds: readonly Round[], fresh: Round | undefined): readonly Trouble[] {
  const heard = rounds.flatMap((round) => {
    const said = round.states[carrier];
    return said && said.attempts > 0 ? [{ round, colour: said.status, holdsUntil: round.at + 3 * said.seconds }] : [];
  });
  // a new piece begins with whatever came too late, or said something else than the one before
  const begins = heard.flatMap(({ round, colour }, index) => {
    const before = heard[index - 1];
    return before?.colour === colour && round.at <= before.holdsUntil ? [] : [index];
  });
  const minuteOf = ({ at }: Round): number => Math.floor(at / minute) * minute;
  return begins.flatMap((begin, index) => {
    const end = begins[index + 1] ?? heard.length;
    const [first, last, next] = [heard[begin], heard[end - 1], heard[end]];
    const state = first && ({ red: 'down', yellow: 'slow', green: undefined, gray: undefined } as const)[first.colour];
    if (!state || !last) return [];
    const is_end_known = next !== undefined && next.round.at <= last.holdsUntil;
    const to = last.round === fresh ? null : minuteOf(is_end_known ? next.round : last.round);
    return [{ carrier, state, from: minuteOf(first.round), to, is_end_known }];
  });
}

/** The content of a database, a moment and a zone: everything that the answers depend on. */
export class Expected {
  readonly #tables: Tables;
  readonly #at: number;
  readonly #php: FromPhp;
  readonly #clock: ZoneClock;
  readonly #rounds: ReadonlyMap<number, readonly Round[]>;

  constructor(tables: Tables, at: number, php: FromPhp, clock: ZoneClock) {
    this.#tables = tables;
    this.#at = at;
    this.#php = php;
    this.#clock = clock;
    const rows = Map.groupBy(tables.of('tcp_probe_round'), (row) => number(row, 'node_id'));
    this.#rounds = new Map(
      [...rows].map(([node, own]) => [
        node,
        own.toSorted((a, b) => number(a, 'minute') - number(b, 'minute')).map((row) => roundOf(row)),
      ]),
    );
  }

  #targetsOf(probe: Row | undefined): readonly Row[] {
    const group = probe ? number(probe, 'group_id') : 1;
    return this.#tables.of('tcp_probe_target').filter((row) => number(row, 'group_id') === group);
  }

  #probeOf(node: number): Row | undefined {
    return this.#tables.of('tcp_probe').find((row) => number(row, 'node_id') === node);
  }

  /** What can count at this moment, the newest at the end. */
  #roundsOf(node: number): readonly Round[] {
    return (this.#rounds.get(node) ?? []).filter((round) => round.at <= this.#at + ahead);
  }

  #counts(round: Round | undefined, targets: number): round is Round {
    return round !== undefined && this.#at - round.at <= 3 * minutesBetween(targets) * minute;
  }

  /** How each carrier is reached now, by a round that the caller chooses. */
  #lines(node: number, newest: Round | undefined) {
    const probe = this.#probeOf(node);
    const isOn = probe !== undefined && number(probe, 'enabled') !== 0;
    const targets = this.#targetsOf(probe);
    const fresh = this.#counts(newest, targets.length) ? newest : undefined;
    const lineOf = (carrier: Carrier) => {
      if (!isOn || !targets.some((target) => target['carrier'] === carrier)) {
        return { state: 'not_tested', latency_ms: null };
      }
      const said = fresh?.states[carrier];
      const colour = !said ? 'gray' : said.status === 'gray' ? said.raw : said.status;
      return { state: colours[colour], latency_ms: colour === 'gray' ? null : (said?.latency ?? null) };
    };
    return { lineOf, isUnmeasured: isOn && targets.length > 0 && !fresh?.isReadable };
  }

  status(row: Row): JsonObject {
    const at = this.#at;
    const id = number(row, 'id');
    const last = number(row, 'node_heartbeat');
    const state = last === 0 ? 'never' : last > at - 180 ? 'online' : last > at - 600 ? 'late' : 'offline';
    const people = this.#tables
      .of('online_log')
      .filter((one) => number(one, 'node_id') === id && number(one, 'last_time') > at - 90)
      .map((one) => text(one, 'user_id'));
    const { lineOf, isUnmeasured } = this.#lines(id, this.#roundsOf(id).at(-1));
    const lines = { telecom: lineOf('telecom'), unicom: lineOf('unicom'), mobile: lineOf('mobile') };
    const states = Object.values(lines).map((line) => line.state);
    const limit = BigInt(text(row, 'node_bandwidth_limit'));
    const isUsedUp = limit !== 0n && BigInt(text(row, 'node_bandwidth')) >= limit;
    const problems = [
      ...(state === 'offline' || state === 'late' ? [state] : []),
      ...(isUsedUp ? ['out_of_traffic'] : []),
      ...(states.includes('down') ? ['carrier_down'] : []),
      ...(states.includes('slow') ? ['carrier_slow'] : []),
      ...(isUnmeasured ? ['not_measured'] : []),
    ];
    return {
      id,
      visible: number(row, 'type') !== 0,
      status: {
        state,
        last_check_in: last === 0 ? null : this.#clock.text(last),
        users_online: new Set(people).size,
      },
      traffic: { used_bytes: number(row, 'node_bandwidth') },
      carriers: lines,
      problem: number(row, 'type') === 0 || state === 'never' ? null : (problems[0] ?? null),
    };
  }

  row(row: Row): JsonObject {
    const status = this.status(row);
    const set = /^[A-Za-z]{2}$/.test(text(row, 'country'));
    const recognised = this.#php.countries.get(text(row, 'name'));
    if (!set && recognised === undefined)
      throw new Error(`PHP was not asked about the name of node ${text(row, 'id')}`);
    const none = recognised === 'OTHER';
    const speed = number(row, 'node_speedlimit');
    const limit = number(row, 'node_bandwidth_limit');
    const reset = number(row, 'bandwidthlimit_resetday');
    return {
      ...status,
      name: text(row, 'name'),
      address: text(row, 'server'),
      country: set ? text(row, 'country').toUpperCase() : none ? null : (recognised ?? null),
      country_source: set ? 'set' : none ? null : 'recognised',
      protocol: protocols[text(row, 'sort')] ?? 'unknown',
      protocol_number: number(row, 'sort'),
      level: number(row, 'node_class'),
      group: number(row, 'node_group'),
      speed_limit_mbps: speed === 0 ? null : speed,
      rate: rateOf(row, this.#clock.hour(this.#at), this.#php),
      traffic: {
        used_bytes: number(row, 'node_bandwidth'),
        limit_bytes: limit === 0 ? null : limit,
        reset_day: reset === 0 ? null : reset,
      },
    };
  }

  node(row: Row): JsonObject {
    const [ipv4, ipv6] = [text(row, 'ipv4'), text(row, 'ipv6')];
    return {
      ...this.row(row),
      ...settingsOf(text(row, 'custom_config')),
      resolved: { ipv4: ipv4 === '127.0.0.1' ? null : ipv4, ipv6: ipv6 === '::1' ? null : ipv6 },
    };
  }

  /**
   * A day, minute by minute: each minute belongs to one round at most, and a cell has whatever its 15 minutes say. It
   * is slower than it could be, and easy to believe.
   */
  #history(rounds: readonly Round[], said: (round: Round) => Said | undefined, now: string) {
    const start = (Math.floor(this.#at / 900) - 95) * 15;
    const end = start + 96 * 15;
    // a clock that is ahead can be in a minute, and in a quarter of an hour, that has not begun here
    const newest = Math.max(this.#at, rounds.at(-1)?.at ?? 0);
    const minutes: (Measured | undefined)[] = Array.from({ length: end - start + 1 }, () => undefined);
    const all: Said[] = [];
    rounds.forEach((round, index) => {
      const one = said(round);
      if (!one || one.attempts === 0) return;
      all.push(one);
      const from = Math.floor(round.at / minute);
      const next = Math.floor((rounds[index + 1]?.at ?? newest + minute) / minute);
      for (let at = from; at < next && (at - from) * minute < one.seconds; at++) {
        if (at - start < minutes.length) {
          minutes[at - start] = {
            said: one,
            seconds: Math.min(minute, one.seconds - (at - from) * minute),
          };
        }
      }
    });
    const measured = (from: number, to: number) => {
      const own = minutes.slice(from, to).filter((one) => one !== undefined);
      return { own, seconds: own.reduce((sum, one) => sum + one.seconds, 0) };
    };
    const minutesUntil = (from: number, to: number) =>
      Math.max(1, Math.min(to, Math.ceil(newest / minute - start)) - from);
    const cells = Array.from({ length: 96 }, (_, cell) => {
      const [from, to] = [cell * 15, cell * 15 + 15];
      const { own, seconds } = measured(from, to);
      const coverage = Math.min(100, percent(seconds, minutesUntil(from, to) * minute, 0));
      const parts = [...new Set(own.map((one) => one.said))];
      const has = (colour: Colour): boolean => parts.some((part) => part.colour === colour);
      const good = coverage >= 80 && !has('gray') ? 'ok' : 'unknown';
      return {
        state: has('red') ? 'down' : has('yellow') ? 'slow' : cell === 95 ? now : good,
        successes: parts.reduce((sum, part) => sum + part.success, 0),
        attempts: parts.reduce((sum, part) => sum + part.attempts, 0),
        coverage_percent: coverage,
      };
    });
    const covered = measured(0, 96 * 15).seconds;
    return {
      availability_percent:
        all.length === 0 ? null : percent(all.filter((one) => one.success > 0).length, all.length, 2),
      coverage_percent: Math.min(100, percent(covered, minutesUntil(0, 96 * 15) * minute, 1)),
      cells,
    };
  }

  connectivity(node: number): JsonObject {
    const probe = this.#probeOf(node);
    const targets = this.#targetsOf(probe);
    const threshold = probe ? number(probe, 'threshold_ms') : 250;
    const interval = minutesBetween(targets.length) * minute;
    const start = (Math.floor(this.#at / 900) - 95) * 900;
    const rounds = this.#roundsOf(node).filter((round) => round.at >= start);
    const latest = rounds.at(-1);
    const isOn = probe !== undefined && number(probe, 'enabled') !== 0;
    const fresh = isOn && this.#counts(latest, targets.length) ? latest : undefined;
    const { lineOf } = this.#lines(node, latest);
    const troubles: Trouble[] = [];

    const ofCarrier = (carrier: Carrier) => {
      const line = lineOf(carrier);
      const history = this.#history(
        rounds,
        (round) => {
          const said = round.states[carrier];
          return said && { ...said, colour: said.status };
        },
        line.state === 'not_tested' ? 'unknown' : line.state,
      );
      troubles.push(...troublesOf(carrier, rounds, fresh));
      const ofTarget = (target: Row) => {
        const read = (round: Round) => {
          const found = round.results.find((one) => one.target === number(target, 'id'));
          if (!found) return undefined;
          // measured for another carrier, before the target was changed
          const samples = found.carrier === carrier ? found.latencies : [];
          const latencies = samples.filter((one) => one !== null);
          const latency = middle(latencies);
          const isGood = latencies.length === samples.length && (latency ?? 0) <= threshold;
          const colour: Colour =
            samples.length === 0 ? 'gray' : latencies.length === 0 ? 'red' : isGood ? 'green' : 'yellow';
          return {
            colour,
            success: latencies.length,
            attempts: samples.length,
            seconds: round.states[carrier]?.seconds ?? 60,
            latency,
          };
        };
        const last = fresh && read(fresh);
        const state = colours[last?.colour ?? 'gray'];
        return {
          id: number(target, 'id'),
          label: text(target, 'label'),
          address: text(target, 'ip'),
          port: number(target, 'port'),
          state,
          latency_ms: last?.latency ?? null,
          successes: last?.success ?? 0,
          attempts: last?.attempts ?? 0,
          ...this.#history(rounds, read, state),
        };
      };
      return {
        ...line,
        ...history,
        targets: targets.filter((target) => target['carrier'] === carrier).map(ofTarget),
      };
    };
    const answer = {
      enabled: isOn,
      threshold_ms: threshold,
      interval_seconds: interval,
      last_measured: latest ? this.#clock.text(latest.at) : null,
      from: this.#clock.text(start),
      to: this.#clock.text(this.#at),
      cell_minutes: 15,
      carriers: { telecom: ofCarrier('telecom'), unicom: ofCarrier('unicom'), mobile: ofCarrier('mobile') },
    };
    return {
      ...answer,
      troubles: troubles
        .toSorted((a, b) => b.from - a.from || carriers.indexOf(a.carrier) - carriers.indexOf(b.carrier))
        .map((one) => ({
          ...one,
          from: this.#clock.text(one.from),
          to: one.to === null ? null : this.#clock.text(one.to),
        })),
    };
  }
}
