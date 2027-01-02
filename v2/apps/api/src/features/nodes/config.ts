import { decodePhpJson, PhpDecodeError, PhpFloat, PhpMap, type PhpValue } from '@panel/legacy';

/**
 * `true`: the value is harmless. `web address`: its host is, and a user, a password or a token can stand in the rest. A
 * group: what is harmless in it.
 */
type Harmless = true | 'web address' | Group;
interface Group {
  readonly [name: string]: Harmless;
}

const webSocket: Group = { path: true, headers: { Host: true } };
const grpc: Group = { 'grpc-service-name': true, serviceName: true };
const plugin: Group = { mode: true, host: true };

/**
 * The settings whose values may be shown, each at its own place. Only what the subscriptions or the program on the node
 * read by this name can stand here, so that it is certain what a value means. Everything else is hidden: a setting that
 * nobody knows can be a secret, and so can everything that is free text.
 *
 * Left out on purpose, because they are secret: server_key, private_key and obfs_password; and because they are free
 * text: header and content. `short_ids` are shown: the first is in the subscription of every customer, and nobody gets
 * in with one alone, because the node asks for the UUID of a customer as well.
 */
const harmless: Group = {
  // where customers and the node find each other
  offset_port_user: true,
  offset_port_node: true,
  host: true,
  sni: true,
  servicename: true,
  path: true,
  network: true,
  'ws-opts': webSocket,
  ws_opts: webSocket,
  'grpc-opts': grpc,
  grpc_opts: grpc,
  // handed on as they are, without a look at what is in them
  'h2-opts': {},
  h2_opts: {},
  'http-opts': {},
  http_opts: {},

  // how the connection is protected
  security: true,
  tls: true,
  method: true,
  encryption: true,
  flow: true,
  fingerprint: true,
  allow_insecure: true,
  verify_cert: true,
  enable_vless: true,
  enable_xtls: true,
  enable_reality: true,
  'reality-opts': {
    dest: true,
    proxy_protocol_ver: true,
    server_names: true,
    public_key: true,
    min_client_ver: true,
    max_client_ver: true,
    max_time_diff: true,
    short_ids: true,
  },

  // how it is carried
  udp: true,
  uot: true,
  congestion_control: true,
  obfs: true,
  plugin: true,
  plugin_option: plugin,
  'plugin-opts': plugin,
  Hy2Opts: {
    up_mbps: true,
    down_mbps: true,
    obfs: true,
    obfs_min_packet_size: true,
    obfs_max_packet_size: true,
    hop_ports: true,
    hop_interval: true,
    masquerade: { type: true, url: 'web address', rewrite_host: true, insecure: true, dir: true, status_code: true },
  },
};

const hidden = { hidden: true } as const;

/**
 * An address on the web that is plainly one: the host, with or without a port, and then the end or what can only come
 * after a host. Everything else is no address, or one that programs read in different ways: a text behind `https:`, a
 * user before an @, a backslash, a space. There the supposed host can be a part of a secret, or not the host at all.
 */
const plainAddress = /^https?:\/\/((?:[\w.-]+|\[[\da-fA-F:.]+\])(?::\d{1,5})?)(?:[/?#]|$)/;

const hostOf = (value: PhpValue): string | undefined =>
  typeof value === 'string' ? plainAddress.exec(value)?.[1] : undefined;

/** What may be seen of a value. `harmless` says what is known of it by its name; undefined when that is nothing. */
function shown(value: PhpValue, harmless: Harmless | undefined): unknown {
  if (harmless === undefined) return hidden;
  if (Array.isArray(value)) return value.map((item: PhpValue) => shown(item, harmless));
  if (value instanceof PhpMap) return shownGroup(value, typeof harmless === 'object' ? harmless : {});
  if (value === null) return value;
  if (harmless === 'web address') return { ...hidden, host: hostOf(value) };
  // one value where there should be several, such as a key in place of the options of REALITY
  if (harmless !== true) return hidden;
  if (typeof value === 'string' || typeof value === 'boolean') return value;
  const number = Number(value instanceof PhpFloat ? value.value : value);
  // JSON has no word for infinity
  return Number.isFinite(number) ? number : hidden;
}

/** `__proto__` is left out: in an object of JavaScript it is no name like the others, and no setting is called so. */
const shownGroup = (settings: PhpMap, harmless: Group): Record<string, unknown> =>
  Object.fromEntries(
    [...settings]
      .filter(([name]) => name !== '__proto__')
      .map(([name, value]) => [name, shown(value, Object.hasOwn(harmless, name) ? harmless[name] : undefined)]),
  );

export interface ShownConfig {
  readonly config: Record<string, unknown> | null;
  readonly config_problem: 'empty' | 'unreadable' | 'list' | 'single_value' | null;
}

/**
 * The settings of a node without what is secret. They are read as the nodes and the subscriptions read them, so what is
 * unreadable here is unreadable there.
 */
export function shownConfig(text: string): ShownConfig {
  const none = (config_problem: ShownConfig['config_problem']): ShownConfig => ({ config: null, config_problem });
  if (text.trim() === '') return none('empty');
  let settings: PhpValue;
  try {
    settings = decodePhpJson(text);
  } catch (error) {
    if (error instanceof PhpDecodeError) return none('unreadable');
    throw error;
  }
  if (Array.isArray(settings)) return none('list');
  if (!(settings instanceof PhpMap)) return none('single_value');
  return { config: shownGroup(settings, harmless), config_problem: null };
}
