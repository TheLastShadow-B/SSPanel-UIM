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
    await expect(row(page, 1)).toContainText('正常');
    const words = page.getByRole('group', { name: '状态更新' });

    // a minute
    operator.expect(`no answer ${statusRequest}`);
    await operator.hasFiles();
    await world.server.cut();
    await later(stage, operator, 15);
    await expect(words).toContainText(/^连不上服务器，这是\s*\d\d 秒前\s*的状态。$/);
    await expect(row(page, 1)).toContainText('正常');
    await expect(page.getByRole('alert')).toHaveCount(0);
    await picture(page, 'nodes-server-away');
    await later(stage, operator, 45);
    await expect(words).toContainText('1 分钟前');
    await world.server.mend();
    await later(stage, operator, 15);
    await expect(words).toHaveText('');
    await expect(row(page, 1)).toContainText('正常');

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
    const counts = page.getByRole('list', { name: '节点概况' });
    const numbers = counts.getByRole('listitem');
    await expect(numbers).toHaveText(['离线 1', '有问题 0', '正常 0', '已隐藏 0', '等待上报 4']);
    await picture(page, 'nodes-waiting');
    // they can be looked at alone, and the number goes when nobody is waited for any more
    await counts.getByRole('button', { name: '等待上报 4', exact: true }).click();
    await expect(page.locator('[data-row]')).toHaveCount(4);
    await expect(page).toHaveURL(/\/admin\/nodes\?state=awaited$/);
    await counts.getByRole('button', { name: '等待上报 4', exact: true }).click();
    await expect(page.locator('[data-row]')).toHaveCount(5);

    // all but one check in again, and after two minutes that one is offline
    await checkIn(world, 1, 2, 3);
    await later(stage, operator, 15);
    for (const id of [1, 2, 3]) await expect(row(page, id)).toContainText('正常');
    await expect(row(page, 4)).toContainText('等待上报');
    await later(stage, operator, 90);
    await expect(row(page, 4)).toContainText('离线');
    await expect(words).toHaveText('');
    await expect(numbers).toHaveText(['离线 2', '有问题 0', '正常 3', '已隐藏 0']);
  },
});
