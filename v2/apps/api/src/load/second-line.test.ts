import { expect, test } from 'vitest';
import { nodeApi } from '../features/node-api/index.ts';
import { nodes } from '../features/nodes/index.ts';
import { session } from '../features/session/index.ts';
import { testPanel } from '../features/session/fixture.ts';
import { watched, whileLocked } from '../testing/database.ts';
import { Visitor } from '../testing/visitor.ts';

const { account, database, db, options, start } = await testPanel();
const sent: string[] = [];
const { app } = start({
  features: [session, nodes, nodeApi],
  database: watched(database, { sent: (what) => sent.push(what) }),
});
await db.insertInto('node').values({ id: 1n, name: 'one', password: 'one' }).execute();
await db.updateTable('config').set({ value: '0' }).where('item', '=', 'check_node_ip').execute();

const key = encodeURIComponent('the node key of the tests');
const askAsNode = async (): Promise<string> => {
  const answer = await app.request(`/mod_mu/users?key=${key}&node_id=1`, { headers: { host: 'panel.example.com' } });
  return `${answer.status} ${(await answer.text()).slice(0, 8)}`;
};

test('however many pages wait for the database, half of the connections are left for the nodes', async () => {
  const operator = new Visitor(app);
  await operator.signIn((await account({ is_admin: 1 })).email);
  expect(await askAsNode()).toBe('200 {"ret":1');

  await whileLocked(options, 'session', async ({ waiting, end }) => {
    const pages = Array.from({ length: 20 }, () => operator.send('GET', '/api/v1/admin/nodes/status'));
    const signIns = Array.from({ length: 3 }, () => operator.send('GET', '/api/v1/session'));
    // who sends a request is asked for before anything else, and that is in the line too
    await expect.poll(waiting).toBe(5);
    expect(await Promise.all([askAsNode(), askAsNode(), askAsNode()])).toEqual(Array(3).fill('200 {"ret":1'));
    expect(await waiting()).toBe(5);

    sent.length = 0;
    await end();
    const answers = await Promise.all([...pages, ...signIns]);
    expect(answers.map(({ status }) => status)).toEqual(Array(23).fill(200));
  });
  // and the twenty did not each read all the nodes
  const readings = sent.filter((what) => what === 'Select node').length;
  expect(readings).toBeGreaterThan(0);
  expect(readings).toBeLessThan(8);
});
