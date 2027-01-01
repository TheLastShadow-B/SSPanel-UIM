import { mkdirSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { dirname } from 'node:path';
import type { AppFile } from './app-file.ts';
import { environment, inFolder } from './environment.ts';
import { panelName } from './front.ts';
import { nodes, serverOf, unsupported, type TestNode } from './nodes.ts';
import { byIpv6, ways, type Program, type Way } from './ways.ts';
import { outboundOf } from './xray.ts';

/** How often a node asks and reports, in seconds. */
export const period = 5;

function write(path: readonly string[], content: string | object): void {
  const file = inFolder(...path);
  mkdirSync(dirname(file), { recursive: true });
  // every one of these programs reads JSON, two of them as the YAML that it also is
  writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content, undefined, 1));
}

const nodeSettings = ({ id, nodeType, isOnIpv6 }: Pick<TestNode, 'id' | 'isOnIpv6'> & { nodeType: string }) => ({
  PanelType: 'SSpanel',
  ApiConfig: {
    ApiHost: `http://${panelName}`,
    ApiKey: environment.fault === 'wrong-key' ? 'a wrong key' : environment.nodeKey,
    NodeID: id,
    NodeType: nodeType,
    Timeout: 5,
  },
  ControllerConfig: {
    ListenIP: isOnIpv6 ? '::' : '0.0.0.0',
    SendIP: '0.0.0.0',
    UpdatePeriodic: period,
    // the settings for REALITY are those of the panel
    DisableLocalREALITYConfig: true,
    CertConfig: { CertMode: 'file', CertFile: '/shared/certificate.pem', KeyFile: '/shared/key.pem' },
  },
});

/** Writes what XrayR reads: all nodes in one process, and each kind that it may not manage in one of its own. */
export function writeNodeProgram(): void {
  const common = { Log: { Level: 'warning' } };
  write(['nodes', 'config.yml'], { ...common, Nodes: nodes.map(nodeSettings) });
  for (const node of unsupported) {
    write(['tries', String(node.id), 'config.yml'], { ...common, Nodes: [nodeSettings({ ...node, isOnIpv6: false })] });
  }
}

const groupOf = ({ customer, node }: Way): string => `${customer}-${node.id}`;
const quoted = (text: string): string => text.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
const providerOf = (customer: number): string => `customer-${customer}`;
const controllerPort = 9090;

/** What Clash is told: whose file to read, as the panel sent it, and which door leads to which node in it. */
function clashSettings(own: readonly Way[], files: ReadonlyMap<number, AppFile>): object {
  const customers = [...new Set(own.map(({ customer }) => customer))];
  return {
    mode: 'rule',
    'log-level': 'warning',
    ipv6: true,
    'external-controller': `0.0.0.0:${controllerPort}`,
    'proxy-providers': Object.fromEntries(
      customers.map((customer) => [
        providerOf(customer),
        {
          type: 'file',
          path: `./files/${customer}.yaml`,
          'health-check': { enable: false },
          override: { 'additional-prefix': `${customer} `, 'ip-version': byIpv6.has(customer) ? 'ipv6' : 'ipv4' },
        },
      ]),
    ),
    'proxy-groups': own.map((way) => ({
      name: groupOf(way),
      type: 'select',
      use: [providerOf(way.customer)],
      filter: `^${way.customer} ${quoted(nameIn(files, way))}$`,
    })),
    listeners: own.map((way) => ({
      name: `door-${way.door.port}`,
      type: 'http',
      listen: '::',
      port: way.door.port,
      proxy: groupOf(way),
    })),
    rules: ['MATCH,REJECT'],
  };
}

function entryOf(files: ReadonlyMap<number, AppFile>, { customer, node }: Way) {
  const entry = files.get(customer)?.nodes.get(serverOf(node.id));
  if (!entry) throw new Error(`the file of customer ${customer} does not have the node ${node.name}`);
  return entry;
}
const nameIn = (files: ReadonlyMap<number, AppFile>, way: Way): string => entryOf(files, way).name;

function xraySettings(own: readonly Way[], files: ReadonlyMap<number, AppFile>): object {
  const [door, out] = [(way: Way) => `door ${groupOf(way)}`, (way: Way) => `node ${groupOf(way)}`];
  return {
    // why a connection failed is said at this level
    log: { loglevel: 'info' },
    dns: { servers: ['localhost'] },
    inbounds: own.map((way) => ({ tag: door(way), listen: '0.0.0.0', port: way.door.port, protocol: 'http' })),
    outbounds: own.map((way) => ({ tag: out(way), ...outboundOf(entryOf(files, way)) })),
    routing: { rules: own.map((way) => ({ inboundTag: [door(way)], outboundTag: out(way) })) },
  };
}

const waysWith = (program: Program): readonly Way[] => ways.filter((way) => way.program === program);

export function writeClients(files: ReadonlyMap<number, AppFile>): void {
  for (const program of ['clash', 'second'] as const) {
    write([program, 'config.yaml'], clashSettings(waysWith(program), files));
    writeFiles(program, files);
  }
  write(['xray', 'config.json'], xraySettings(waysWith('xray'), files));
}

function writeFiles(program: Program, files: ReadonlyMap<number, AppFile>): readonly number[] {
  const wanted = new Set(waysWith(program).map(({ customer }) => customer));
  const found = [...files].filter(([customer]) => wanted.has(customer));
  for (const [customer, { text }] of found) write([program, 'files', `${customer}.yaml`], text);
  return found.map(([customer]) => customer);
}

function reload(host: string, customer: number): Promise<void> {
  return new Promise((resolve, reject) => {
    request({
      host,
      port: controllerPort,
      method: 'PUT',
      path: `/providers/proxies/${providerOf(customer)}`,
      agent: false,
    })
      .once('response', (answer) => {
        answer.resume();
        if (answer.statusCode === 204) resolve();
        else reject(new Error(`Clash did not take the new file of customer ${customer}: ${answer.statusCode ?? 0}`));
      })
      .once('error', reject)
      .end();
  });
}

/** The apps get new files, and read them without being started again. */
export async function renewFiles(files: ReadonlyMap<number, AppFile>): Promise<void> {
  const hosts = { clash: environment.clientAddress, second: environment.secondAddressV6 } as const;
  for (const program of ['clash', 'second'] as const) {
    await Promise.all(writeFiles(program, files).map((customer) => reload(hosts[program], customer)));
  }
}

/** Where each client program listens first, to see whether it is there. */
export const firstDoors = (['clash', 'second', 'xray'] as const).flatMap((program) =>
  waysWith(program)
    .slice(-1)
    .map(({ door }) => door),
);
