import type { Entry } from './app-file.ts';

// Xray cannot read a file for Clash. This turns one node of it into settings for Xray, as the apps do that are built
// around it; nothing comes from anywhere else.

/** Who signed the certificate of the nodes, as on a real node somebody whom every device knows. */
const certificates = [{ usage: 'verify', certificateFile: '/shared/ca.pem' }];

const names: Readonly<Record<string, string>> = { tcp: 'raw', '': 'raw' };

function transport(entry: Entry): object {
  const serverName = entry.servername ?? entry.sni ?? '';
  const webSocket = entry['ws-opts'];
  const at = { host: serverName, path: webSocket?.path ?? '/' };
  switch (entry.network) {
    case 'ws':
      return webSocket?.['v2ray-http-upgrade']
        ? { network: 'httpupgrade', httpupgradeSettings: at }
        : { network: 'ws', wsSettings: at };
    case 'grpc':
      return { network: 'grpc', grpcSettings: { serviceName: entry['grpc-opts']?.['grpc-service-name'] ?? '' } };
    case 'xhttp':
      return { network: 'xhttp', xhttpSettings: { host: serverName } };
    case undefined:
    default:
      return { network: names[entry.network ?? ''] ?? entry.network };
  }
}

function security(entry: Entry): object {
  const serverName = entry.servername ?? entry.sni ?? '';
  const reality = entry['reality-opts'];
  if (reality) {
    return {
      security: 'reality',
      realitySettings: {
        serverName,
        publicKey: reality['public-key'],
        shortId: reality['short-id'],
        fingerprint: entry['client-fingerprint'] ?? 'chrome',
      },
    };
  }
  // the protocol is never without it
  return entry.tls || entry.type === 'trojan' ? { security: 'tls', tlsSettings: { serverName, certificates } } : {};
}

function hysteria(entry: Entry): object {
  const { up, down, obfs } = entry;
  const [least, most] = [entry['obfs-min-packet-size'], entry['obfs-max-packet-size']];
  return {
    protocol: 'hysteria',
    settings: { version: 2, address: entry.server, port: entry.port },
    streamSettings: {
      network: 'hysteria',
      hysteriaSettings: { version: 2, auth: entry.password },
      security: 'tls',
      tlsSettings: { serverName: entry.sni, alpn: ['h3'], certificates },
      sockopt,
      finalmask: {
        ...(up && down && { quicParams: { congestion: 'brutal', brutalUp: `${up} mbps`, brutalDown: `${down} mbps` } }),
        ...(obfs && {
          udp: [
            {
              type: 'salamander',
              settings: { password: entry['obfs-password'], ...(least && most && { packetSize: `${least}-${most}` }) },
            },
          ],
        }),
      },
    },
  };
}

function account(entry: Entry): object {
  const at = { address: entry.server, port: entry.port };
  switch (entry.type) {
    case 'ss':
      return { protocol: 'shadowsocks', settings: { ...at, method: entry.cipher, password: entry.password } };
    case 'trojan':
      return { protocol: 'trojan', settings: { ...at, password: entry.password } };
    case 'vmess':
      return { protocol: 'vmess', settings: { ...at, id: entry.uuid, security: entry.cipher } };
    case 'vless':
      return { protocol: 'vless', settings: { ...at, id: entry.uuid, encryption: 'none', flow: entry.flow ?? '' } };
    case 'hysteria2':
    case 'tuic':
      throw new Error(`Xray is not asked for ${entry.type} like this`);
  }
}

// a name has an address of each kind here, and the panel is asked about this one
const sockopt = { domainStrategy: 'UseIPv4' };

export function outboundOf(entry: Entry): object {
  if (entry.type === 'hysteria2') return hysteria(entry);
  return { ...account(entry), streamSettings: { ...transport(entry), ...security(entry), sockopt } };
}
