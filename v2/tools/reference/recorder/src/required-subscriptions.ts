// The cases of /sub, for required.ts. They are written down here from the old code and not taken from the generator,
// so that something that is missing there is missed here.

const ports = ['offset-port-user', 'offset-port-node'];

/** The options of a node that Clash.php and Stash.php read. */
const ofClash = {
  shadowsocks: ['plugin', 'plugin-option', 'udp'],
  ss2022: [...ports, 'method', 'udp', 'server-key', 'uot'],
  tuic: [...ports, 'host', 'congestion-control'],
  vmess: [
    ...[...ports, 'security', 'encryption', 'network', 'header', 'host', 'allow-insecure', 'udp'],
    ...['ws-opts', 'h2-opts', 'http-opts', 'grpc-opts'],
  ],
  vless: [
    ...[...ports, 'security', 'network', 'header', 'host', 'allow-insecure', 'flow', 'fingerprint', 'udp'],
    ...['reality-opts', 'private-key', 'public-key', 'server-names', 'short-ids', 'ws-opts', 'h2-opts', 'grpc-opts'],
  ],
  trojan: [...ports, 'header', 'network', 'host', 'allow-insecure', 'udp', 'ws-opts', 'grpc-opts'],
  hysteria2: [
    ...[...ports, 'Hy2Opts', 'host', 'up-mbps', 'down-mbps', 'obfs', 'obfs-password'],
    ...['obfs-min-packet-size', 'obfs-max-packet-size', 'hop-ports', 'hop-interval'],
  ],
};
/** Those that Surge.php reads. */
const ofSurge = {
  shadowsocks: ['plugin', 'plugin-option', 'udp'],
  ss2022: [...ports, 'method', 'server-key', 'udp'],
  tuic: [...ports, 'host', 'allow-insecure'],
  vmess: [...ports, 'network', 'header', 'security', 'allow-insecure', 'ws-opts', 'host', 'path', 'sni', 'udp'],
  vless: [
    ...[...ports, 'security', 'network', 'header', 'host', 'flow', 'allow-insecure', 'ws-opts', 'path', 'grpc-opts'],
    ...['servicename', 'reality-opts', 'private-key', 'public-key', 'server-names', 'short-ids'],
  ],
  trojan: [...ports, 'header', 'network', 'host', 'sni', 'allow-insecure', 'ws-opts', 'udp'],
  hysteria2: [
    ...[...ports, 'host', 'allow-insecure', 'Hy2Opts', 'down-mbps', 'obfs', 'obfs-password'],
    ...['hop-ports', 'hop-interval'],
  ],
};

/** The four ways in which an option can stand in the settings of a node. */
export const ways = { there: 'is there', missing: 'is not there', empty: 'is empty', wrong: 'has the wrong type' };

const options = (format: string, read: Readonly<Record<string, readonly string[]>>): Record<string, string> =>
  Object.fromEntries(
    Object.entries(read).flatMap(([kind, names]) =>
      names.flatMap((name) =>
        Object.entries(ways).map(([way, says]) => [
          `${format}-${kind}-${name}-${way}`,
          `${format}: ${name} of ${kind} ${says}`,
        ]),
      ),
    ),
  );

/** In every format, also in those that take the nodes of clash as they are. */
const always = {
  'kind-0': 'a node of the kind 0, Shadowsocks',
  'kind-1': 'a node of the kind 1, Shadowsocks 2022',
  'kind-2': 'a node of the kind 2, TUIC',
  'kind-3': 'a node of the kind 3, WireGuard, which no format writes',
  'kind-11': 'a node of the kind 11, VMess',
  'kind-12': 'a node of the kind 12, VLESS',
  'kind-14': 'a node of the kind 14, Trojan',
  'kind-15': 'a node of the kind 15, Hysteria 2',
  'kind-99': 'a node of a kind that nobody knows',
  'nodes-none': 'no node',
  'nodes-one': 'one node',
  'nodes-many': 'many nodes',
  'names-odd': 'odd names',
  'regions-all': 'nodes of every region',
  'regions-several': 'nodes that fit several regions',
  'regions-none': 'nodes that fit no region',
  'entry-few': 'nodes with and without the address of an entry group',
  'unread-method': 'a Shadowsocks node with a method, which does not count: it is the one of the customer',
};
/** In the three formats that write nodes in their own way. */
const own = {
  'names-like-numbers': 'names like numbers',
  'names-like-booleans': 'names like yes, no and nothing',
  'names-like-dates': 'names like dates',
  'names-with-signs': 'names with signs',
  'names-with-line-breaks': 'names with line breaks',
  'names-outside-ascii': 'names outside ASCII',
  'names-with-control-characters': 'names with characters that cannot be seen',
  'names-very-long': 'very long names',
  'names-equal': 'equal names',
  'settings-empty': 'node settings that are empty',
  'settings-one-value': 'node settings that are one value',
  'settings-broken': 'node settings that PHP cannot read',
  numbers: 'ports that are no whole numbers',
  'odd-texts': 'texts that are no name of a server',
  addresses: 'every form of an address',
  'entry-each': 'every reason to change the address of an entry node, or not to',
  credentials: 'the ways to prove who a customer is',
  'customer-credentials': 'customers with other passwords, ports and methods',
  'method-no-text': 'a Shadowsocks 2022 method that is no text',
  'vmess-transports': 'VMess over every transport',
  'vless-transports': 'VLESS over every transport',
  'trojan-transports': 'Trojan over every transport',
  'reality-keys': 'REALITY private keys in both alphabets of base64, and with = at the end',
  'unread-ports': 'a Shadowsocks node with the ports of the other kinds, which do not count',
  'unread-options': 'options of other kinds, which do not count: sni, security, flow, fingerprint, plugin',
  'left-out': 'VMess and VLESS where security, network and host are really not there',
  'hysteria2-no-password': 'Hysteria 2 with gecko and no password for it',
};
const ofProfiles = {
  'passed-on': 'options that are passed on, with everything that JSON can hold',
  'whole-profile': 'the profile that the panel comes with',
  'profile-groups-none': 'a profile whose groups get no names',
  'profile-groups-two': 'a profile with two groups that get the names',
  'profile-groups-missing': 'a profile without the group that gets the names',
  'profile-same-parts': 'a profile with the same parts twice',
};
/** Where these two do not read what Surge reads. */
const ofBoth = { 'unread-insecure': 'allow_insecure of Hysteria 2 and TUIC, which does not count' };
const ofRegions = {
  'regions-hk': 'nodes of one region: HK',
  'regions-jp': 'nodes of one region: JP',
  'regions-us': 'nodes of one region: US',
  'regions-tw': 'nodes of one region: TW',
};
const inFormat = (format: string, cases: Readonly<Record<string, string>>): Record<string, string> =>
  Object.fromEntries(Object.entries(cases).map(([name, about]) => [`${format}-${name}`, `${format}: ${about}`]));

/** What does not depend on the format. */
const around = {
  'sub-host-right': 'the Host of the setting subUrl',
  'sub-host-wrong': 'another Host',
  'sub-address': 'another address in subUrl',
  'sub-address-in-profile': 'the address that Surge writes into the profile',
  'sub-format-unknown': 'a format that is not there',
  'sub-format-json': 'the format json, which the old code has and the route refuses',
  'sub-format-missing': 'no format',
  'sub-token-missing': 'no token',
  'sub-token-unknown': 'an unknown token',
  'sub-token-of-nobody': 'the token of a customer who is gone',
  'sub-token-banned': 'the token of a banned customer',
  'sub-token-other-marks': 'the tokens of customers with other marks, which do not count',
  'sub-token-spelling': 'a token in another spelling, which the database takes as the same',
  'sub-token-cleaned': 'a token that xss_clean changes',
  'sub-token-odd': 'a token with odd characters',
  'sub-path': 'more or less in the path than belongs there',
  'sub-trailing-slash': 'a slash at the end',
  'sub-head': 'HEAD',
  'sub-methods': 'other methods',
  'sub-off': 'the setting Subscribe is off',
  'sub-limit-usual': 'both limits',
  'sub-limit-address': 'the limit of an address',
  'sub-limit-token': 'the limit of a token',
  'sub-limit-what-counts': 'what counts for a limit and what does not',
  'sub-limit-order': 'a request over the first limit does not count for the second',
  'sub-limit-opens': 'a limit opens again when its minute is over',
  'sub-limit-zero': 'limits of 0',
  'sub-limit-off': 'the limits are off',
  'sub-panel-name-quotes': 'a panel name with quotes',
  'sub-panel-name-spaces': 'a panel name with spaces',
  'sub-panel-name-chinese': 'a panel name in Chinese',
  'sub-panel-name-emoji': 'a panel name with an emoji',
  'sub-panel-name-signs': 'a panel name with the signs of a header',
  'sub-panel-name-mixed': 'a panel name with quotes, spaces and Chinese',
  'sub-panel-name-empty': 'an empty panel name',
  'sub-panel-name-long': 'a long panel name',
  'sub-panel-page': 'another address of the panel',
  'sub-customer-expired': 'expired customers',
  'sub-customer-expires-now': 'a customer who expires this very second',
  'sub-customer-out-of-traffic': 'a customer out of traffic',
  'sub-customer-at-traffic': 'a customer exactly at the traffic',
  'sub-expire-extremes': 'class_expire at its extremes',
  'sub-traffic-largest': 'the largest numbers of traffic',
  'sub-log-on': 'the subscription log is on',
  'sub-log-off': 'the subscription log is off',
  'sub-log-refused': 'a refused request with the log on',
  'sub-log-agent': 'user agents in the log',
  'sub-log-agent-empty': 'no user agent',
  'sub-log-agent-long': 'a very long user agent',
  'sub-log-agent-cleaned': 'a user agent that xss_clean changes',
  'sub-log-no-row': 'the setting of the subscription log has no row',
  'sub-notify': 'a customer is told of a new address',
  'sub-notify-no-row': 'the setting of the notice has no row',
  'sub-level-and-group': 'customers of other levels and groups',
  'sub-administrator': 'administrators',
  'sub-entry-customer': 'customers with and without an entry group',
  'sub-entry-settings': 'the settings of the entry groups, right and wrong',
  'clash-levels': 'the nodes that a level and a group give',
  'clash-entry-unread': 'nodes with the address of an entry group, and an option that their kind does not read',
  'clash-names-in-order': 'the order of nodes of one level',
  'surge-names-in-order': 'the order of nodes of one level, in Surge',
};

export const subscriptions: Readonly<Record<string, string>> = {
  ...around,
  ...['clash', 'stash', 'cmfa', 'calsh-hako', 'surge'].reduce(
    (all, format) => ({ ...all, ...inFormat(format, always) }),
    {},
  ),
  ...['clash', 'stash', 'surge'].reduce((all, format) => ({ ...all, ...inFormat(format, own) }), {}),
  ...['clash', 'stash'].reduce((all, format) => ({ ...all, ...inFormat(format, { ...ofProfiles, ...ofBoth }) }), {}),
  ...inFormat('surge', ofRegions),
  'surge-unread-header': 'surge: type http in header over ws, where it does not count',
  'surge-plugin-equals': 'surge: the options of a plugin as a text, with a second = in a value',
  'surge-switch-words': 'surge: words for yes with something around them',
  'calsh-hako-regions-hk': 'calsh-hako: nodes of one region',
  ...options('clash', ofClash),
  ...options('stash', ofClash),
  ...options('surge', ofSurge),
};
