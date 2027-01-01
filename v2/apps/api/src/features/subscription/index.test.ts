import { basename } from 'node:path';
import { testDatabase } from '@panel/db/testing';
import { expect, test } from 'vitest';
import { testApp } from '../../testing/harness.ts';
import { subscription } from './index.ts';
import { addCustomer, addNode, recorded, setSetting } from './testing.ts';

const { database } = await testDatabase();
const db = database.unit();
await setSetting(db, 'enable_rate_limit', '0');
// the customers 20802 and 20803 of the recordings: one has a single node, and the other one has none
for (const id of [20_802, 20_803]) {
  await addCustomer(db, id, {
    passwd: `canary-passwd-${id}`,
    uuid: `ca9a4700-0000-4000-8000-${String(id).padStart(12, '0')}`,
    node_group: id - 20_000,
    u: 2_147_483_648n,
    d: 8_589_934_592n,
    transfer_enable: 107_374_182_400n,
  });
  await db
    .updateTable('link')
    .set({ token: `canary-sub-token-${id}` })
    .where('userid', '=', String(id))
    .execute();
}
await addNode(db, 'The only one', {
  node_group: 802,
  sort: 14,
  server: 'node-80201.example.com',
  custom_config: '{"offset_port_node":443,"host":"www.example.com"}',
});
const { app } = testApp({ features: [subscription], database });

test.each([
  ['clash', 'sub-clash/clash/whole-profile-no-node'],
  ['stash', 'sub-clash/stash/whole-profile-no-node'],
  ['cmfa', 'sub-clash/cmfa/one-node'],
  ['calsh-hako', 'sub-clash/calsh-hako/one-node'],
  ['surge', 'sub-surge/surge/one-node'],
])('an app that asks for %s gets the whole file of the old panel, and what stands around it', async (format, name) => {
  const old = recorded(name);
  const answer = await app.request(`/sub/canary-sub-token-${old.customer}/${format}`, {
    headers: { host: 'panel.example.com' },
  });
  expect([answer.status, [...answer.headers]]).toEqual([200, old.headers]);
  expect(await answer.text()).toBe(old.body);
});

test('the feature is called like its folder, by which `panel check openapi` finds a folder that nobody registered', () => {
  expect(subscription.name).toBe(basename(import.meta.dirname));
});
