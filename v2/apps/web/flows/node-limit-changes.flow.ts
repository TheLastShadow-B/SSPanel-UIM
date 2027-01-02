import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { atTheNodes, checkIn, gigabyte, later, onlyNodes, openNode, statusRequest } from './stage/nodes.ts';
import { factsSeen, openAndStay } from './stage/open-node.ts';
import { hold } from './stage/steps.ts';

export default flow({
  goal: 'Somebody gives a node more traffic while it is open, and not enough. Then they take the limit away. It is the same wherever the page names it, all the time.',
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
    const setLimit = async (limit: bigint): Promise<void> => {
      await world.database
        .unit()
        .updateTable('node')
        .set({ node_bandwidth_limit: limit })
        .where('id', '=', '1')
        .execute();
    };
    await expectLimit('10.00 GB');

    await setLimit(11n * gigabyte);
    for (const [seconds, limit] of [
      [15, '10.00 GB'],
      [50, '11.00 GB'],
      [15, '11.00 GB'],
    ] as const) {
      await later(stage, operator, seconds, { meanwhile: () => checkIn(world, 1) });
      await expectLimit(limit);
    }

    // then they take the limit away, and the details say so before the list knows that nothing is wrong any more
    await setLimit(0n);
    const status = await hold(page, statusRequest);
    await later(stage, operator, 61, { meanwhile: () => checkIn(world, 1), isKept: true });
    await status.asked();
    await expect.poll(async () => (await factsSeen(page)).includes('限额: 不限')).toBe(true);
    await expectLimit('不限');
    status.release();
    await expect(openNode(page)).toContainText('没有问题。');
  },
});
