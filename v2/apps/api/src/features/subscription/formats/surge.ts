import { realityPublicKey, shadowsocks2022Key } from '@panel/core';
import { isPhpArray, phpAt, phpBool, phpInt, phpText, type PhpValue } from '@panel/legacy';
import type { Customer } from '../customer.ts';
import type { Format, SubscribedNode } from '../format.ts';
import fixed from '../profiles/surge.json' with { type: 'json' };

// The file of Surge is lines of text. The manual at https://manual.nssurge.com has a page for each kind of node.

// --- How a value gets into a line ---

/** Bytes when half of a character is in it, which happens when a text stands where a list of names was expected. */
type Text = string | Uint8Array;

function joined(parts: readonly Text[], between = ''): Text {
  if (parts.every((part) => typeof part === 'string')) return parts.join(between);
  return Buffer.concat(parts.flatMap((part, index) => [Buffer.from(index === 0 ? '' : between), Buffer.from(part)]));
}

/**
 * One option of a node: how it begins, such as `sni=`, and the value as PHP makes a text of it. Nothing is put into
 * quotes, because the old panel did not do that either: a comma or a line break in a value ends it there.
 */
const option = (start: string, value: PhpValue): Text => joined([start, phpText(value)]);

/** The same for a value that can be missing or empty: then there is no option. `false` is neither, and prints nothing. */
const optionIfAny = (start: string, value: PhpValue): readonly Text[] =>
  value === null || value === '' ? [] : [option(start, value)];

const yesOrNo = (start: string, value: boolean): string => `${start}${value ? 'true' : 'false'}`;

// --- What the settings of a node say ---

type Read = (...path: readonly (string | number)[]) => PhpValue;

/** `$a ?? $b ?? $c` */
const firstOf = (...values: readonly PhpValue[]): PhpValue => values.find((value) => value !== null) ?? null;

/** `(string) $value` of a setting that is never a single byte, because its place has a name and not a number. */
const wholeText = (value: PhpValue): string => Buffer.from(phpText(value)).toString();

/** filter_var() with FILTER_VALIDATE_BOOLEAN: unlike for phpBool(), the texts `false`, `off` and `no` are no. */
const saysYes = (value: PhpValue): boolean => /^[ \t\r\n\v]*(?:1|true|on|yes)[ \t\r\n\v]*$/i.test(wholeText(value));

/** The port that the customer connects to, which can be another one than the node listens on. */
const portOf = (at: Read): PhpValue => firstOf(at('offset_port_user'), at('offset_port_node'), 443);
const udpOf = (at: Read): string => yesOrNo('udp-relay=', phpBool(firstOf(at('udp'), true)));
/** The first name in the header, or else the one of the node. */
const hostOf = (at: Read): PhpValue => firstOf(at('header', 'request', 'headers', 'Host', 0), at('host'));
/** One of the options for WebSocket, whose group is written in two ways. */
const wsOption = (at: Read, ...path: readonly string[]): PhpValue =>
  phpAt(firstOf(at('ws-opts'), at('ws_opts')), ...path);

/** An upgrade of HTTP is no WebSocket: nothing is put into frames after it. Older versions of Surge do not know it. */
const wsKind = (network: PhpValue): readonly string[] =>
  network === 'httpupgrade' ? ['ws=true', 'ws-http-upgrade=true'] : ['ws=true'];

/** WebSocket for VMess and VLESS, which find the path and the name of the host in the same places. */
const webSocket = (at: Read, network: PhpValue): readonly Text[] => [
  ...wsKind(network),
  ...optionIfAny('ws-path=', phpText(firstOf(wsOption(at, 'path'), at('path')))),
  ...optionIfAny('ws-headers=Host:', phpText(firstOf(wsOption(at, 'headers', 'Host'), hostOf(at)))),
];

/** Surge cannot make the traffic of plain TCP look like HTTP, as Xray does. */
const looksLikeHttp = (at: Read): boolean => at('header', 'type') === 'http';

// --- The kinds of nodes ---

interface Policy {
  readonly type: string;
  readonly port: PhpValue;
  /** What stands behind the address and the port, in this order. */
  readonly options: readonly Text[];
}

/** undefined leaves the node out: one line that Surge does not understand, and it refuses the whole file. */
type Writer = (customer: Customer, at: Read) => Policy | undefined;

/** Those that Surge knows, of the methods that a customer can have. */
const shadowsocksMethods = new Set([
  'aes-128-gcm',
  'aes-192-gcm',
  'aes-256-gcm',
  'chacha20-ietf-poly1305',
  'xchacha20-ietf-poly1305',
  '2022-blake3-aes-128-gcm',
  '2022-blake3-aes-256-gcm',
]);
const obfsPlugins: readonly PhpValue[] = ['obfs', 'obfs-local', 'simple-obfs'];

/** The options of the plugin, which are written as a group or as one text: `obfs=http;obfs-host=www.example.com`. */
function obfsOf(at: Read): readonly Text[] | undefined {
  const given = firstOf(at('plugin_option'), at('plugin-opts'));
  let [mode, host] = [phpAt(given, 'mode'), phpAt(given, 'host')];
  if (typeof given === 'string') {
    for (const pair of given.split(';')) {
      const [name, ...value] = pair.split('=');
      if (name === 'obfs') mode = value.join('=');
      if (name === 'obfs-host') host = value.join('=');
    }
  }
  return mode === 'http' || mode === 'tls' ? [option('obfs=', mode), ...optionIfAny('obfs-host=', host)] : undefined;
}

/** The only kind with the port of the customer. */
const shadowsocks: Writer = ({ port, method, passwd }, at) => {
  const obfs = obfsPlugins.includes(at('plugin')) ? obfsOf(at) : [];
  if (!shadowsocksMethods.has(method) || !obfs) return undefined;
  return {
    type: 'ss',
    port,
    options: [option('encrypt-method=', method), option('password=', passwd), ...obfs, udpOf(at)],
  };
};

const shadowsocks2022: Writer = ({ passwd }, at) => {
  const method = firstOf(at('method'), '2022-blake3-aes-128-gcm');
  if (typeof method !== 'string' || !shadowsocksMethods.has(method)) return undefined;
  const key = shadowsocks2022Key(passwd, method);
  if (key === undefined) return undefined;
  const serverKey = firstOf(at('server_key'), '');
  return {
    type: 'ss',
    port: portOf(at),
    options: [
      option('encrypt-method=', method),
      option('password=', serverKey === '' ? key : `${wholeText(serverKey)}:${key}`),
      udpOf(at),
    ],
  };
};

/** Version 5. As `tuic`, versions of Surge before 6 would take it for version 4, which has no uuid. */
const tuic: Writer = ({ uuid, passwd }, at) => {
  const host = at('host');
  return {
    type: 'tuic-v5',
    port: portOf(at),
    options: [
      option('uuid=', uuid),
      option('password=', passwd),
      ...optionIfAny('sni=', typeof host === 'string' ? host : null),
      yesOrNo('skip-cert-verify=', saysYes(at('allow_insecure'))),
    ],
  };
};

/** Over these, VMess and Trojan work in Surge. */
const plainOrWs: readonly PhpValue[] = ['tcp', 'ws', 'httpupgrade'];

const vmess: Writer = ({ uuid }, at) => {
  const network = firstOf(at('network'), 'tcp');
  const security = at('security');
  const isPlain = network === 'tcp';
  if (!plainOrWs.includes(network) || (isPlain && looksLikeHttp(at))) return undefined;
  // Surge has REALITY for VLESS alone, and XTLS for nothing. Without them the node would refuse the customer
  if (security === 'reality' || security === 'xtls') return undefined;
  const isEncrypted = security === 'tls';
  const sni = firstOf(at('sni'), phpText(firstOf(wsOption(at, 'headers', 'Host'), hostOf(at))));
  return {
    type: 'vmess',
    port: portOf(at),
    options: [
      option('username=', uuid),
      // the nodes accept no other header, and Surge would send an older one
      'vmess-aead=true',
      ...(isPlain ? ['ws=false'] : webSocket(at, network)),
      yesOrNo('tls=', isEncrypted),
      ...(isEncrypted
        ? [...optionIfAny('sni=', sni), yesOrNo('skip-cert-verify=', phpBool(at('allow_insecure')))]
        : []),
      udpOf(at),
    ],
  };
};

function grpc(at: Read): readonly Text[] {
  const given = firstOf(at('grpc-opts'), at('grpc_opts'));
  const name = isPhpArray(given)
    ? firstOf(phpAt(given, 'grpc-service-name'), phpAt(given, 'serviceName'))
    : at('servicename');
  return ['grpc=true', ...optionIfAny('grpc-service-name=', phpText(name))];
}

/** The part for REALITY, or undefined when the app would have no key and could not connect. */
function realityOf(at: Read): readonly Text[] | undefined {
  const own = (...path: readonly (string | number)[]): PhpValue => at('reality-opts', ...path);
  const key = realityPublicKey(wholeText(own('private_key'))) ?? wholeText(own('public_key'));
  if (key === '') return undefined;
  return [
    ...optionIfAny('sni=', phpText(firstOf(own('server_names', 0), hostOf(at)))),
    option('reality-public-key=', key),
    ...optionIfAny('reality-short-id=', phpText(own('short_ids', 0))),
  ];
}

/** What carries VLESS, or undefined when Surge cannot do it: REALITY works over TCP and gRPC, and gRPC only encrypted. */
function transportOf(
  at: Read,
  network: PhpValue,
  { isEncrypted, isReality }: { readonly isEncrypted: boolean; readonly isReality: boolean },
): readonly Text[] | undefined {
  // PHP finds `true` equal to every text, so to the first one that the old panel compared it with
  if (network === 'tcp' || network === true) return looksLikeHttp(at) ? undefined : [];
  if (network === 'ws' || network === 'httpupgrade') return isReality ? undefined : webSocket(at, network);
  return network === 'grpc' && isEncrypted ? grpc(at) : undefined;
}

const visionFlows = ['xtls-rprx-vision', 'xtls-rprx-vision-udp443'];

const vless: Writer = ({ uuid }, at) => {
  const network = firstOf(at('network'), 'tcp');
  const security = firstOf(at('security'), 'none');
  const isReality = security === 'reality';
  const isTls = security === 'tls' || security === 'xtls';
  const isEncrypted = isReality || isTls;
  if (!isEncrypted && security !== 'none') return undefined;

  const transport = transportOf(at, network, { isEncrypted, isReality });
  // Vision works on encrypted TCP only. Any other flow is unknown to Surge, and without it the node refuses the customer
  const flow = network === 'tcp' && isEncrypted ? wholeText(at('flow')) : '';
  const encryption = isReality
    ? realityOf(at)
    : isTls
      ? ['tls=true', ...optionIfAny('sni=', hostOf(at)), yesOrNo('skip-cert-verify=', saysYes(at('allow_insecure')))]
      : [];
  if (!transport || !encryption || (flow !== '' && !visionFlows.includes(flow))) return undefined;
  return {
    type: 'vless',
    port: portOf(at),
    options: [option('username=', uuid), ...transport, ...optionIfAny('flow=', flow), ...encryption],
  };
};

const trojan: Writer = ({ uuid }, at) => {
  const network = firstOf(at('header', 'type'), at('network'), 'tcp');
  if (!plainOrWs.includes(network)) return undefined;
  const [path, host] = [wsOption(at, 'path'), wsOption(at, 'headers', 'Host')];
  const ws = [
    ...wsKind(network),
    // unlike for the other kinds, these are written when they are there and empty
    ...(path === null ? [] : [option('ws-path=', path)]),
    ...(host === null ? [] : [option('ws-headers=Host:', host)]),
  ];
  return {
    type: 'trojan',
    port: portOf(at),
    options: [
      option('password=', uuid),
      ...optionIfAny('sni=', firstOf(at('host'), at('sni'))),
      yesOrNo('skip-cert-verify=', phpBool(at('allow_insecure'))),
      ...(network === 'tcp' ? [] : ws),
      udpOf(at),
    ],
  };
};

/** Surge has an option for each way of hiding the traffic, and its value is the password. */
const hidings: ReadonlyMap<PhpValue, string> = new Map([
  ['salamander', 'salamander-password='],
  ['gecko', 'gecko-password='],
]);
/** In seconds. Surge changes the port no more often than this. */
const shortestHop = 5;

const hysteria2: Writer = ({ passwd }, at) => {
  const own = (name: string): PhpValue => at('Hy2Opts', name);
  const [obfs, password] = [firstOf(own('obfs'), ''), firstOf(own('obfs_password'), '')];
  const isHidden = obfs !== '' && password !== '';
  const hiding = hidings.get(obfs);
  if (isHidden && hiding === undefined) return undefined;
  const down = phpInt(own('down_mbps'));
  const ports = wholeText(own('hop_ports')).replaceAll(' ', '').replaceAll(',', ';');
  const interval = phpInt(firstOf(own('hop_interval'), 30));
  return {
    type: 'hysteria2',
    port: portOf(at),
    options: [
      option('password=', passwd),
      ...(isHidden && hiding !== undefined ? [option(hiding, password)] : []),
      ...(down > 0 ? [option('download-bandwidth=', down)] : []),
      ...(ports === ''
        ? []
        : [
            `port-hopping="${ports}"`,
            option('port-hopping-interval=', interval > shortestHop ? interval : shortestHop),
          ]),
      ...optionIfAny('sni=', at('host')),
      yesOrNo('skip-cert-verify=', phpBool(at('allow_insecure'))),
    ],
  };
};

/** By the number of the protocol. A node of any other kind is left out. */
const writers: ReadonlyMap<number, Writer> = new Map([
  [0, shadowsocks],
  [1, shadowsocks2022],
  [2, tuic],
  [11, vmess],
  [12, vless],
  [14, trojan],
  [15, hysteria2],
]);

/** The line of a node. The name is free text and stands there as it is, whatever signs are in it. */
function lineOf(customer: Customer, { name, kind, server, settings }: SubscribedNode): Text | undefined {
  const policy = writers.get(kind)?.(customer, (...path) => phpAt(settings, ...path));
  return policy && joined([`${name} = ${policy.type}`, server, phpText(policy.port), ...policy.options], ', ');
}

// --- The groups ---

/** What in the name of a node tells its region. A name that tells several belongs to the first of them here. */
const regions = [
  { region: 'HK', signs: ['HK', '香港', '🇭🇰'] },
  { region: 'JP', signs: ['JP', '日本', '🇯🇵'] },
  { region: 'US', signs: ['US', '美国', '🇺🇸'] },
  { region: 'TW', signs: ['TW', '台湾', '🇹🇼'] },
] as const;
type Region = (typeof regions)[number]['region'];

const regionOf = (name: string): Region | undefined =>
  regions.find(({ signs }) => signs.some((sign) => name.includes(sign)))?.region;

/** A group that the customer chooses from. It must not be empty, so one without a node leads past all of them. */
const group = (name: string, members: readonly string[]): string =>
  `${name} = select, ${(members.length === 0 ? ['DIRECT'] : members).join(', ')}`;

function groupsOf(names: readonly string[]): readonly string[] {
  const byRegion = Map.groupBy(names, regionOf);
  const withNodes = (...wanted: readonly Region[]) => wanted.filter((region) => byRegion.has(region));
  return [
    'Default Routing = select, Global, DIRECT, REJECT',
    group('Global', withNodes('HK', 'US', 'JP', 'TW')),
    ...regions.map(({ region }) => group(region, byRegion.get(region) ?? [])),
    'Apple & MS = select, Default Routing, Global, DIRECT',
    group('AI Services', withNodes('US', 'JP')),
  ];
}

// --- The file ---

/** An empty section still has an empty line of its own. */
const section = (name: string, lines: readonly Text[]): readonly Text[] => [`[${name}]`, joined(lines, '\n'), ''];

export const surge = {
  name: 'surge',
  contentType: 'text/plain;charset=UTF-8',
  write: ({ customer, nodes, link }) => {
    const written = nodes.flatMap((node) => {
      const line = lineOf(customer, node);
      return line === undefined ? [] : [{ name: node.name, line }];
    });
    const names = written.map(({ name }) => name);
    return joined(
      [
        // after 12 hours Surge has to get the file from this address again before it goes on
        `#!MANAGED-CONFIG ${link}/surge interval=43200 strict=true`,
        '',
        ...section('General', fixed.general),
        ...section(
          'Proxy',
          written.map(({ line }) => line),
        ),
        ...section('Proxy Group', groupsOf(names)),
        ...section('Rule', fixed.rules),
      ],
      '\n',
    );
  },
} satisfies Format;
