import type { Question } from '../../packages/legacy/src/testing/questions.ts';
import type { Wire, WireKey } from '../../packages/legacy/src/testing/wire.ts';
import { Texts } from './generate-text.ts';
import type { Random } from './random.ts';

export const int = (value: number | bigint): { i: string } => ({ i: String(value) });

export function float(value: number): { f: string } {
  const bits = Buffer.alloc(8);
  bits.writeDoubleBE(value);
  return { f: bits.toString('hex') };
}

export const map = (entries: Readonly<Record<string, Wire>>): Wire => ({ m: Object.entries(entries) });

/**
 * Zones that differ in how they change their clocks. Node and PHP must have the same history of them:
 * v2/docs/legacy.md says where the two disagree about the years before 1970.
 */
const otherZones = [
  'Europe/London', // the offset in winter is 0
  'Europe/Dublin', // the tz database calls its winter time the exception
  'Europe/Berlin',
  'America/New_York',
  'America/Los_Angeles',
  'America/St_Johns', // half an hour off
  'Asia/Beirut', // changes at midnight
  'Australia/Sydney', // the southern half of the year
  'Australia/Lord_Howe', // moves by half an hour
  'Asia/Kathmandu',
  'Asia/Kolkata',
  'Asia/Hong_Kong',
  'Asia/Tokyo',
  'Africa/Casablanca', // changes around Ramadan
  'Pacific/Apia', // left out a whole day
  'Pacific/Kiritimati',
];

const dayInSeconds = 86_400;
/** 1 January 1000 and 31 December 9999: what a DATETIME can hold. */
const firstDay = Date.UTC(1000, 0, 1) / 1000;
const lastDay = Date.UTC(9999, 11, 31) / 1000;

/** Makes questions of every kind. The same source of random numbers gives the same questions. */
export class Generator {
  readonly #random: Random;
  readonly #texts: Texts;

  constructor(random: Random) {
    this.#random = random;
    this.#texts = new Texts(random);
  }

  question(name: Question['function']): Question {
    switch (name) {
      case 'json':
      case 'yaml':
        return { function: name, value: this.value(name) };
      case 'etag':
        return { function: name, value: this.#nodeAnswer(), header: this.#header() };
      case 'datetime':
      case 'hour': {
        const zone = this.#zone();
        return { function: name, value: int(this.#moment(zone)), zone };
      }
      case 'strtotime': {
        const zone = this.#zone();
        return { function: name, value: this.#dateTime(zone), zone };
      }
    }
  }

  // --- values ---

  value(target: 'json' | 'yaml'): Wire {
    const r = this.#random;
    // a value that is refused hides everything else in it, so only few have such a part
    const refused = r.chance(0.02);
    return r.weighted<Wire>([
      [4, () => this.#scalar(target, refused)],
      [12, () => this.#array(target, refused, r.int(1, 4), r.int(1, 25))],
      [2, () => this.#array(target, refused, r.int(4, 9), r.int(10, 80))],
      [2, () => this.#settings()],
      [1, () => this.users(r.int(0, 12))],
      [0.2, () => this.#nested(target)],
    ]);
  }

  #scalar(target: 'json' | 'yaml', refused: boolean): Wire {
    const r = this.#random;
    if (refused && r.chance(0.3))
      return r.chance(0.5) ? { b: this.#texts.broken() } : float(r.pick([NaN, Infinity, -Infinity]));
    return r.weighted<Wire>([
      [1, () => null],
      [1, () => r.chance(0.5)],
      [3, () => this.#int()],
      [target === 'json' ? 6 : 2, () => this.#float()],
      [target === 'json' ? 8 : 16, () => this.#texts.text()],
      [1, () => []],
    ]);
  }

  #int(): Wire {
    const r = this.#random;
    return r.weighted<Wire>([
      [3, () => int(r.int(-10, 65_535))],
      [2, () => int(r.int(0, 2 ** 40))],
      [1, () => int(r.pick([2n ** 53n, -(2n ** 53n) - 1n, 2n ** 63n - 1n, -(2n ** 63n), 2n ** 31n, 10n ** 17n]))],
      [1, () => int(BigInt.asIntN(64, (BigInt(r.int(0, 2 ** 32)) << 32n) + BigInt(r.int(0, 2 ** 32))))],
    ]);
  }

  #float(): Wire {
    const r = this.#random;
    const sign = r.pick([1, 1, -1]);
    return r.weighted<Wire>([
      // any bits at all, but not the ones that JSON refuses
      [3, () => float(this.#anyFloat())],
      [3, () => float((sign * r.int(0, 10 ** r.int(0, 9))) / 10 ** r.int(0, 6))],
      // no fraction
      [3, () => float(sign * r.int(0, 10 ** r.int(0, 9)))],
      // around the places where PHP changes to an exponent
      [3, () => float(sign * r.pick([1, 1.5, 9.99, 1.2345678901234567, r.next() * 10]) * 10 ** r.int(-7, 22))],
      [
        1,
        () =>
          float(
            sign *
              r.pick([
                0,
                0.1,
                0.1 + 0.2,
                1e15,
                1e16,
                1e17,
                1e18,
                1e21,
                1e22,
                123456789012345680,
                5e-324,
                Number.MAX_VALUE,
                Number.EPSILON,
                2 ** 63,
              ]),
          ),
      ],
    ]);
  }

  #anyFloat(): number {
    const bits = Buffer.alloc(8);
    bits.writeUInt32BE(this.#random.int(0, 2 ** 32 - 1), 0);
    bits.writeUInt32BE(this.#random.int(0, 2 ** 32 - 1), 4);
    const value = bits.readDoubleBE();
    return Number.isFinite(value) ? value : 0;
  }

  #key(target: 'json' | 'yaml'): WireKey {
    const r = this.#random;
    return r.weighted<WireKey>([
      [6, () => this.#texts.settingName()],
      [2, () => this.#texts.text()],
      [target === 'yaml' ? 1 : 0.2, () => this.#texts.key128()],
      [1, () => int(r.pick([0, 1, 2, 7, -1, 443, r.int(-1000, 1000), 2n ** 63n - 1n, -(2n ** 63n)]))],
      // some of these become ints in PHP, and some do not
      [
        1,
        () =>
          r.pick([
            '0',
            '1',
            '-1',
            '01',
            '-0',
            '+1',
            '1.0',
            ' 1',
            '9223372036854775807',
            '9223372036854775808',
            '-9223372036854775808',
            '-9223372036854775809',
            '4294967295',
            '4294967296',
            '',
          ]),
      ],
    ]);
  }

  #array(target: 'json' | 'yaml', refused: boolean, depth: number, budget: number): Wire {
    const r = this.#random;
    const length = r.int(0, Math.min(budget, r.pick([2, 4, 8, 25])));
    const share = Math.floor(budget / Math.max(length, 1));
    const item = (): Wire =>
      depth > 1 && r.chance(0.35) ? this.#array(target, refused, depth - 1, share) : this.#scalar(target, refused);
    return r.weighted<Wire>([
      [4, () => r.list(length, item)],
      [6, () => ({ m: r.list(length, () => [this.#key(target), item()] as const) })],
      // int keys: a list, or one with a gap, another start or another order
      [1, () => ({ m: this.#intKeys(length).map((key) => [int(key), item()] as const) })],
    ]);
  }

  #intKeys(length: number): number[] {
    const r = this.#random;
    const keys = r.list(length, (index) => index);
    return r.pick([keys, keys, keys.toReversed(), keys.map((key) => key + 1), keys.filter((key) => key !== 1)]);
  }

  /** Arrays in arrays, up to and beyond the depth at which json_encode gives up. */
  #nested(target: 'json' | 'yaml'): Wire {
    const r = this.#random;
    const depth = target === 'json' ? r.pick([50, 511, 512, 513, 514]) : r.int(10, 60);
    let value: Wire = target === 'json' ? [] : this.#scalar(target, false);
    for (let level = 1; level < depth; level++) value = r.chance(0.5) ? [value] : map({ a: value });
    return value;
  }

  // --- the panel's own shapes ---

  /** A node as src/Services/Subscribe writes it. */
  proxy(): Wire {
    const r = this.#random;
    const t = this.#texts;
    const transport = r.pick<Wire>([
      null,
      map({ path: r.pick(['/', '/ws?ed=2048', '']), headers: map({ Host: 'cdn.example.com' }) }),
      map({ 'grpc-service-name': t.shortId() }),
    ]);
    const server = r.pick(['hk1.example.com', '192.0.2.7', '2001:db8::7', 'xn--fiqs8s.example.com']);
    const common = { name: t.nodeName(), server, port: int(r.int(1, 65_535)), udp: r.chance(0.8) };
    return r.pick<() => Wire>([
      () =>
        map({
          ...common,
          type: 'ss',
          password: r.pick([t.key(), `${t.key()}:${t.key()}`, t.shortId()]),
          cipher: '2022-blake3-aes-128-gcm',
          plugin: '',
          'plugin-opts': null,
        }),
      () =>
        map({
          ...common,
          type: 'vmess',
          uuid: t.uuid(),
          alterId: int(0),
          cipher: 'auto',
          tls: r.chance(0.5),
          'skip-cert-verify': false,
          servername: '',
          network: r.pick(['', 'ws', 'grpc']),
          'ws-opts': transport,
          'h2-opts': null,
          'http-opts': null,
          'grpc-opts': null,
        }),
      () =>
        map({
          ...common,
          type: 'vless',
          uuid: t.uuid(),
          tls: true,
          servername: 'www.example.com',
          network: 'tcp',
          'client-fingerprint': 'chrome',
          'ws-opts': transport,
          'reality-opts': map({ 'public-key': t.key().slice(0, 43), 'short-id': t.shortId() }),
          flow: 'xtls-rprx-vision',
        }),
      () =>
        map({
          ...common,
          type: 'hysteria2',
          password: t.uuid(),
          sni: 'www.example.com',
          up: r.pick(['100 Mbps', '50']),
          obfs: 'salamander',
          'obfs-password': t.shortId(),
          ports: r.pick(['20000-30000', '443,8443', '1000']),
          'hop-interval': int(30),
        }),
    ])();
  }

  #settings(): Wire {
    const r = this.#random;
    const proxies = r.list(r.int(0, 6), () => this.proxy());
    const names = r.list(r.int(0, 8), () => this.#texts.nodeName());
    return map({
      'mixed-port': int(7890),
      dns: map({ enable: true, 'fake-ip-filter': ['+.lan', '*.example.com'], nameserver: ['tls://192.0.2.53#Global'] }),
      proxies,
      'proxy-groups': [
        map({ name: 'Global', type: 'select', proxies: names, filter: '(?i)hk|港', interval: int(300) }),
      ],
      rules: r.list(r.int(0, 8), () => this.#texts.text()),
    });
  }

  /** Users as GET /mod_mu/users answers them. */
  users(count: number): Wire {
    const r = this.#random;
    return r.list(count, (index) =>
      map({
        id: int(index + 1),
        node_speedlimit: r.pick([int(0), float(0), float(1.5), float(100)]),
        node_iplimit: int(r.int(0, 5)),
        method: 'aes-128-gcm',
        port: int(r.int(10_000, 65_535)),
        passwd: r.pick([this.#texts.key(), this.#texts.uuid(), this.#texts.text()]),
      }),
    );
  }

  /** The data part of an answer to a node is always an array. */
  #nodeAnswer(): Wire {
    const r = this.#random;
    return r.weighted<Wire>([
      [3, () => this.users(r.int(0, 20))],
      [
        2,
        () =>
          map({
            node_speedlimit: this.#float(),
            sort: int(r.int(0, 15)),
            server: 'hk1.example.com',
            custom_config: this.proxy(),
            type: 'Panel',
            version: '2025.1.0',
          }),
      ],
      [3, () => this.#array('json', r.chance(0.02), 3, 20)],
    ]);
  }

  #header(): string {
    return this.#random.pick([
      '',
      '{etag}',
      '{etag}',
      '{etag}, W/"0"',
      '*',
      'W/""',
      '"{etag}"',
      'W/"ef46db3751d8e999"',
      '{etag}x',
      'w/{etag}',
    ]);
  }

  // --- time ---

  #zone(): string {
    const r = this.#random;
    return r.weighted([
      [4, () => 'Asia/Shanghai'],
      [1, () => 'UTC'],
      [6, () => r.pick(otherZones)],
    ]);
  }

  /** A moment, often close to one at which the zone changes its clocks. */
  #moment(zone: string): number {
    const r = this.#random;
    const any = r.weighted([
      [6, () => r.int(Date.UTC(1980, 0, 1) / 1000, Date.UTC(2060, 0, 1) / 1000)],
      [2, () => r.int(Date.UTC(1900, 0, 1) / 1000, Date.UTC(2150, 0, 1) / 1000)],
      [1, () => r.int(firstDay, lastDay)],
    ]);
    if (r.chance(0.4)) return any;
    const change = Temporal.Instant.fromEpochMilliseconds(any * 1000)
      .toZonedDateTimeISO(zone)
      .getTimeZoneTransition(r.pick(['next', 'previous']));
    if (!change) return any;
    return (
      change.epochMilliseconds / 1000 +
      r.weighted([
        [2, () => r.int(-2, 2)],
        [3, () => r.int(-14_400, 14_400)],
        [1, () => r.int(-dayInSeconds, dayInSeconds)],
      ])
    );
  }

  #dateTime(zone: string): string | null {
    const r = this.#random;
    return r.weighted<string | null>([
      [
        1,
        () =>
          r.pick([
            '',
            null,
            '0000-00-00 00:00:00',
            '1989-06-04 00:05:00',
            '1970-01-01 00:00:00',
            '1000-01-01 00:00:00',
            '9999-12-31 23:59:59',
            '2038-01-19 03:14:08',
          ]),
      ],
      // days that MariaDB lets through only when it is told to: PHP carries them over
      [1, () => `${r.int(1000, 9999)}-${r.pick(['00', '02', '04', '12'])}-${r.pick(['00', '30', '31'])} 12:00:00`],
      [
        20,
        () => {
          // around a change the text is written with the offset before or after it, so that it falls into the gap too
          const moment = this.#moment(zone) + r.pick([0, 0, 1800, 3600, -3600]);
          const local = Temporal.Instant.fromEpochMilliseconds(moment * 1000)
            .toZonedDateTimeISO(zone)
            .toPlainDateTime();
          const moved = local.add({ minutes: r.pick([0, 0, 0, 30, 60, -60]) });
          return `${moved.toPlainDate().toString()} ${moved.toPlainTime().toString({ smallestUnit: 'second' })}`;
        },
      ],
    ]);
  }
}

/** Each value with one thing left out or made simpler, for finding the smallest one that still differs. */
export function simpler(wire: Wire): Wire[] {
  if (typeof wire === 'string') return shorter(wire);
  if (wire === null || typeof wire !== 'object' || 'i' in wire || 'f' in wire || 'b' in wire) return [];
  if ('m' in wire) {
    const { m } = wire;
    return [
      ...m.map(([, value]) => value),
      ...halves(m).map((part) => ({ m: part })),
      ...m.map((_, index) => ({ m: m.toSpliced(index, 1) })),
      ...m.flatMap(([key, value], index) => [
        ...simpler(value).map((part) => ({ m: m.with(index, [key, part]) })),
        ...(typeof key === 'string' ? shorter(key) : []).map((part) => ({ m: m.with(index, [part, value]) })),
      ]),
    ];
  }
  return [
    ...wire,
    ...halves(wire),
    ...wire.map((_, index) => wire.toSpliced(index, 1)),
    ...wire.flatMap((value, index) => simpler(value).map((part) => wire.with(index, part))),
  ];
}

function shorter(text: string): string[] {
  const characters = Array.from(text);
  if (characters.length === 0) return [];
  const half = Math.ceil(characters.length / 2);
  const single = characters.length > 60 ? [] : characters.map((_, index) => characters.toSpliced(index, 1));
  return [characters.slice(half), characters.slice(0, -half), ...single].map((part) => part.join(''));
}

function halves<T>(items: readonly T[]): T[][] {
  const half = Math.ceil(items.length / 2);
  return items.length < 4 ? [] : [items.slice(half), items.slice(0, half)];
}
