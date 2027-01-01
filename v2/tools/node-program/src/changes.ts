import { appFileOf, type AppFile } from './app-file.ts';
import { ownCustomer, people, refused, withApp, type TestCustomer } from './customers.ts';
import { customerRow, type Session } from './data.ts';
import { environment } from './environment.ts';
import { fetchThrough, isOpen } from './fetch.ts';
import type { FirstTraffic } from './first-steps.ts';
import { nodeCalled, portOf, type TestNode } from './nodes.ts';
import { period, renewFiles, writeClients, writeNodeProgram } from './programs.ts';
import { found, patience, point, seconds, sql, tryAll } from './steps.ts';
import { untilAllAsked } from './waiting.ts';
import { customerCalled, otherNode, wayOf, waysOf, type Way } from './ways.ts';

// What the operator changes: before the nodes start, and while they run.

async function filesOf(whose: readonly TestCustomer[]): Promise<ReadonlyMap<number, AppFile>> {
  const files = new Map<number, AppFile>();
  // a few at a time, as the panel has few processes
  for (let at = 0; at < whose.length; at += 8) {
    const some = await Promise.all(whose.slice(at, at + 8).map(async ({ id }) => [id, await appFileOf(id)] as const));
    for (const [id, file] of some) files.set(id, file);
  }
  return files;
}

async function change(session: Session, id: number, values: Readonly<Record<string, string>>): Promise<void> {
  const names = Object.keys(values);
  const set = names.map((name) => `\`${name}\` = ?`).join(', ');
  const { affected } = await session.run(`UPDATE user SET ${set} WHERE id = ?`, [...Object.values(values), id]);
  if (affected !== 1) throw new Error(`${customerCalled(id)}, could not be changed`);
}

let firstFiles: ReadonlyMap<number, AppFile> = new Map();

/** Before the nodes start: the apps get their files, and then some of the customers lose what they had. */
export async function beforeTheNodes(): Promise<void> {
  firstFiles = await filesOf(withApp);
  writeClients(firstFiles);
  writeNodeProgram();
  await sql(async (session) => {
    for (const { id, then } of refused) await change(session, id, then);
    await session.run('DELETE FROM user WHERE id = ?', [people.addedLater.id]);
  });
}

const movedNode = otherNode;
const movedPort = portOf(movedNode.id) + 1000;
const newKeyNode = nodeCalled('Shadowsocks 2022 aes-128');
const newPathNode = nodeCalled('Trojan WebSocket TLS');
const changedNodes = [movedNode, newKeyNode, newPathNode];
/** Whether the file from before still leads to this node. */
export const isUnchanged = ({ node }: Way): boolean => !changedNodes.includes(node);

/**
 * Hysteria 2 keeps one connection for everything, and XrayR looks at who somebody is only when that one begins. So a
 * customer who is banned goes on over it, with every panel. After that the app begins anew.
 */
async function bannedWithOpenConnection(customer: number): Promise<void> {
  const open = waysOf(customer).filter(({ node }) => node.nodeType === 'Hysteria2');
  // outside of the books, which hold what the nodes have to report
  const went = await Promise.all(open.map(({ door }) => fetchThrough(door, { up: 100, down: 100, patience })));
  found.notes.push(
    `on ${went.filter(({ ok }) => ok).length} of ${open.length} nodes with Hysteria 2 the banned customer went on over a connection that was open before`,
  );
  const file = firstFiles.get(customer);
  // Clash does not read a file again in which nothing is new
  if (file) await renewFiles(new Map([[customer, { ...file, text: `${file.text}\n# again\n` }]]));
}

/** The operator changes several things at once, while the nodes run. */
export async function changes(before: FirstTraffic): Promise<void> {
  const { bannedLater, addedLater, twoDevices } = people;
  const settings = new Map<TestNode, object>([
    [movedNode, { offset_port_node: String(movedPort), offset_port_user: String(movedPort) }],
    [newKeyNode, { server_key: Buffer.alloc(16, 'another').toString('base64') }],
    [newPathNode, { path: '/other', 'ws-opts': { path: '/other' } }],
  ]);
  let since = 0;
  await sql(async (session) => {
    await session.run('START TRANSACTION');
    for (const [node, more] of settings) {
      const config = JSON.stringify({ ...node.settings, ...more });
      await session.run('UPDATE node SET custom_config = ? WHERE id = ?', [config, node.id]);
    }
    await change(session, bannedLater.id, { is_banned: '1', banned_reason: 'made up' });
    const row = customerRow(addedLater);
    await session.run(
      `INSERT INTO user (${Object.keys(row)
        .map((name) => `\`${name}\``)
        .join(', ')}) VALUES (${Object.keys(row)
        .map(() => '?')
        .join(', ')})`,
      Object.values(row),
    );
    for (const customer of refused) {
      const usual = customerRow(customer);
      const names = Object.keys(customer.then);
      await change(session, customer.id, Object.fromEntries(names.map((name) => [name, usual[name] ?? ''])));
    }
    await change(session, twoDevices.id, { node_iplimit: '2' });
    since = Date.now();
    await session.run('COMMIT');
  });
  const [took] = await Promise.all([
    untilAllAsked(since),
    filesOf(withApp.filter(({ id }) => id !== bannedLater.id)).then(renewFiles),
  ]);
  const most = (period + 2) * 1000;
  point(
    'followed',
    took > most ? [`it took ${seconds(took)}`] : [],
    `at most ${seconds(took)}, with a cycle of ${period} s`,
  );

  await bannedWithOpenConnection(bannedLater.id);
  const own = (node: TestNode): Way => wayOf(ownCustomer(node.id), node);
  const [out, added, letIn, moved, others, isOldOpen] = await Promise.all([
    tryAll(waysOf(bannedLater.id).filter(isUnchanged), 'fail'),
    tryAll(waysOf(addedLater.id), 'pass'),
    tryAll([...refused.flatMap(({ id }) => waysOf(id)), ...waysOf(twoDevices.id)], 'pass'),
    tryAll([own(movedNode)], 'pass'),
    tryAll([own(newKeyNode), own(newPathNode)], 'pass'),
    isOpen(environment.nodeAddress, portOf(movedNode.id)),
  ]);
  point('banned', [...before.banned, ...out], 'on every node');
  point('added', [...before.added, ...added], 'on every node');
  point('letIn', letIn, `${refused.length + 1} customers`);
  point(
    'port',
    [...moved, ...(isOldOpen ? ['the old port is still open'] : [])],
    `${movedPort} is open, the old one is not`,
  );
  point('settings', others, `${newKeyNode.name} and ${newPathNode.name}`);
}
