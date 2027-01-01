import { testDatabase } from '@panel/db/testing';
import { toPhpJson } from '@panel/legacy';
import { expect, test } from 'vitest';
import { nodesOf } from './nodes.ts';
import { addNode, customer } from './testing.ts';

const { database } = await testDatabase();
const db = database.unit();

await addNode(db, 'b of class 0', { node_class: 0 });
await addNode(db, 'hidden', { type: 0 });
await addNode(db, 'a of class 1', { node_class: 1 });
await addNode(db, 'A of class 0', { node_class: 0 });
await addNode(db, 'of class 2', { node_class: 2 });
await addNode(db, 'of group 5', { node_group: 5 });
await addNode(db, 'of group 6', { node_group: 6 });
await addNode(db, 'used up', { node_bandwidth: 10n, node_bandwidth_limit: 10n });
await addNode(db, 'nearly used up', { node_bandwidth: 9n, node_bandwidth_limit: 10n });
await addNode(db, 'without a limit', { node_bandwidth: 10n, node_bandwidth_limit: 0n });
await addNode(db, 'twice', { server: 'first.example.com' });
await addNode(db, 'twice', { server: 'second.example.com', password: 'another' });

const names = async (more: Parameters<typeof customer>[0]): Promise<string[]> =>
  (await nodesOf(db, customer(more))).map(({ name }) => name);
const open = ['A of class 0', 'b of class 0', 'nearly used up', 'twice', 'twice', 'without a limit'];

test('a customer sees the nodes of the class and below, of the own group and of none, by class and name', async () => {
  expect(await names({ class: 0 })).toEqual(open);
  expect(await names({ class: 1 })).toEqual([...open, 'a of class 1']);
  expect(await names({ class: 0, node_group: 5 })).toEqual([
    'A of class 0',
    'b of class 0',
    'nearly used up',
    'of group 5',
    ...open.slice(3),
  ]);
});

test('an administrator sees every group, but no node above the own class', async () => {
  const found = await names({ class: 1, is_admin: 1 });
  expect(found).toEqual(expect.arrayContaining(['of group 5', 'of group 6', 'a of class 1']));
  for (const name of ['hidden', 'used up', 'of class 2']) expect(found).not.toContain(name);
});

test('a node comes with its kind, its address and what its settings say', async () => {
  const more = { node_class: 7, node_group: 7, sort: 14, server: '192.0.2.7', custom_config: '{"host":["n",1.50]}' };
  await addNode(db, 'of kind 14', more);
  const found = (await nodesOf(db, customer({ class: 7, node_group: 7 }))).find(({ name }) => name === 'of kind 14');
  expect(found).toMatchObject({ kind: 14, server: '192.0.2.7' });
  expect(toPhpJson(found?.settings ?? null)).toBe('{"host":["n",1.5]}');
});

test('of two nodes with the same name, the older one comes first', async () => {
  const servers = (await nodesOf(db, customer())).filter(({ name }) => name === 'twice').map(({ server }) => server);
  expect(servers).toEqual(['first.example.com', 'second.example.com']);
});
