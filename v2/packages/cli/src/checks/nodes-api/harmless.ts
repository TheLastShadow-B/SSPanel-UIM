// Which settings of a node an operator may read. This is written down from who reads them, and not from the feature:
// the check is worth nothing when both have the same mistake. A place is the names on the way to a value.

const places = (text: string): readonly string[] => text.trim().split(/\s+/);

/** In the subscription of every customer: what the files in src/Services/Subscribe of the old panel take from a node. */
const toCustomers = places(`
  offset_port_user  offset_port_node  host  sni  servicename  path  network  udp  uot  congestion_control
  security  encryption  method  flow  fingerprint  allow_insecure
  ws-opts/path  ws-opts/headers/Host  ws_opts/path  ws_opts/headers/Host
  grpc-opts/serviceName  grpc-opts/grpc-service-name  grpc_opts/serviceName  grpc_opts/grpc-service-name
  plugin  plugin_option/mode  plugin_option/host  plugin-opts/mode  plugin-opts/host
  reality-opts/server_names  reality-opts/public_key  reality-opts/short_ids
  Hy2Opts/hop_ports  Hy2Opts/hop_interval  Hy2Opts/up_mbps  Hy2Opts/down_mbps
  Hy2Opts/obfs  Hy2Opts/obfs_min_packet_size  Hy2Opts/obfs_max_packet_size
`);

/** Read by the program on the node alone: switches, limits, versions, and where it listens or sends strangers to. */
const onTheNode = places(`
  tls  verify_cert  obfs  enable_vless  enable_xtls  enable_reality
  reality-opts/dest  reality-opts/proxy_protocol_ver  reality-opts/min_client_ver  reality-opts/max_client_ver
  reality-opts/max_time_diff
  Hy2Opts/masquerade/type  Hy2Opts/masquerade/rewrite_host  Hy2Opts/masquerade/insecure  Hy2Opts/masquerade/dir
  Hy2Opts/masquerade/status_code
`);

export const harmless: ReadonlySet<string> = new Set([...toCustomers, ...onTheNode]);

/** Read as well, and never shown: keys, passwords, and free text that can hold one. */
export const secret: ReadonlySet<string> = new Set(
  places(`
    server_key  reality-opts/private_key  Hy2Opts/obfs_password  header  Hy2Opts/masquerade/content
  `),
);

/** An address on the web: its host may be read, and the rest can hold a user, a password or a token. */
export const webAddress = 'Hy2Opts/masquerade/url';

/** Handed on to the customers as they are, without a look at what is in them. So only the names in them may be read. */
export const handedOn: ReadonlySet<string> = new Set(places('h2-opts  h2_opts  http-opts  http_opts'));

/** What holds other settings. The names in it may be read, and one value in its place may not. */
export const groups: ReadonlySet<string> = new Set([
  ...handedOn,
  ...[...harmless, webAddress].flatMap((place) => {
    const names = place.split('/').slice(0, -1);
    return names.map((_, index) => names.slice(0, index + 1).join('/'));
  }),
]);
