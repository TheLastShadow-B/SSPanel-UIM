import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { atTheNodes, checkIn, gigabyte, later, onlyNodes, openNode } from './stage/nodes.ts';
import { factsSeen, openAndStay } from './stage/open-node.ts';

export default flow({
  goal: 'Somebody gives a node more traffic while it is open, and not enough. Its limit is the same wherever the page names it, before and after.',
  run: async (stage) => {
    const { world } = stage;
    await onlyNodes(world, [
      { id: 1, name: '一号', row: { node_bandwidth: 12n * gigabyte, node_bandwidth_limit: 10n * gigabyte } },
    ]);
    const { operator, page } = await atTheNodes(stage);
    await openAndStay(operator, page, 1);
    const expectLimit = async (limit: string): Promise<void> => {
      await expect(openNode(page).getByText(/^已用/)).toHaveText(`已用 12.00 GB，限额 ${limit}。`);
      expect((await factsSeen(page)).filter((fact) => fact.startsWith('限额'))).toEqual([`限额: ${limit}`]);
    };
    await expectLimit('10.00 GB');

    await world.database
      .unit()
      .updateTable('node')
      .set({ node_bandwidth_limit: 11n * gigabyte })
      .where('id', '=', '1')
      .execute();
    for (const [seconds, limit] of [
      [15, '10.00 GB'],
      [50, '11.00 GB'],
      [15, '11.00 GB'],
    ] as const) {
      await later(stage, operator, seconds, { meanwhile: () => checkIn(world, 1) });
      await expectLimit(limit);
    }
  },
});
