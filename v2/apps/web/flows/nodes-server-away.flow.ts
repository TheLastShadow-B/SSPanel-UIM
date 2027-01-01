import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { atTheNodes, checkIn, later, onlyNodes, row, statusRequest } from './stage/nodes.ts';

export default flow({
  goal: 'The server is away for some minutes. The operator keeps the list, sees how old it is, and is not alarmed when it is back.',
  run: async (stage) => {
    const { world, picture, named } = stage;
    const names = ['一号', '二号', '三号', '四号'];
    await onlyNodes(world, [
      ...names.map((name, index) => ({ id: index + 1, name })),
      { id: 5, name: '早就离线', secondsAgo: 3600 },
    ]);
    named('GB', 'ms');
    const { operator, page } = await atTheNodes(stage);
    await expect(row(page, 1)).toContainText('在线');
    const words = page.getByRole('group', { name: '状态更新' });

    // a minute
    operator.expect(`no answer ${statusRequest}`);
    await operator.hasFiles();
    await world.server.cut();
    await later(stage, operator, 15);
    await expect(words).toContainText(/^连不上服务器，这是\s*\d\d 秒前\s*的状态。$/);
    await expect(row(page, 1)).toContainText('在线');
    await expect(page.getByRole('alert')).toHaveCount(0);
    await picture(page, 'nodes-server-away');
    await later(stage, operator, 45);
    await expect(words).toContainText('1 分钟前');
    await world.server.mend();
    await later(stage, operator, 15);
    await expect(words).toHaveText('');
    await expect(row(page, 1)).toContainText('在线');

    // longer than a node may be silent: all of them look dead, and have only had nobody to talk to
    await operator.hasFiles();
    await world.server.cut();
    await later(stage, operator, 15);
    await expect(words).toContainText('连不上服务器');
    await later(stage, operator, 11 * 60);
    await expect(words).toContainText('11 分钟前');
    await world.server.mend();
    await later(stage, operator, 15);
    await expect(words).toHaveText('正在等待节点上报。');
    for (const id of [1, 2, 3, 4]) await expect(row(page, id)).toContainText('等待上报');
    await expect(row(page, 5)).toContainText('离线');
    await expect(page.getByRole('button', { name: '离线 1', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: '有问题 1', exact: true })).toBeVisible();
    await picture(page, 'nodes-waiting');

    // all but one check in again, and after two minutes that one is offline
    await checkIn(world, 1, 2, 3);
    await later(stage, operator, 15);
    for (const id of [1, 2, 3]) await expect(row(page, id)).toContainText('在线');
    await expect(row(page, 4)).toContainText('等待上报');
    await later(stage, operator, 90);
    await expect(row(page, 4)).toContainText('离线');
    await expect(words).toHaveText('');
  },
});
