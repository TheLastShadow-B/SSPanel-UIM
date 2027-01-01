import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { addNodes, atTheNodes, later, listRequest, onlyNodes, opener } from './stage/nodes.ts';
import { heading, hold } from './stage/steps.ts';

export default flow({
  goal: 'A new panel has no node: the page says so, and not that something failed. The first node appears by itself.',
  run: async (stage) => {
    const { world, picture } = stage;
    await onlyNodes(world, []);
    const { operator, page } = await atTheNodes(stage);
    await expect(page.getByText('还没有节点。')).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page.getByRole('searchbox')).toHaveCount(0);
    await picture(page, 'nodes-none');
    await addNodes(world, [{ id: 1, name: '第一个' }]);
    await later(stage, operator, 15);
    await expect(opener(page, 1)).toBeVisible();

    // while it loads it says neither, and when it cannot be read it says that and why
    operator.expect(`no answer ${listRequest}`);
    const question = await hold(page, listRequest);
    await page.reload();
    await question.asked();
    await expect(heading(page, '节点')).toBeVisible();
    await expect(page.getByText('加载中…')).toBeAttached();
    await expect(page.getByText('还没有节点。')).toHaveCount(0);
    await operator.hasFiles();
    await world.server.cut();
    question.release();
    // it tries twice more by itself, after one second and after two
    for (let time = 0; time < 2; time++) await later(stage, operator, 2);
    await expect(page.getByRole('alert')).toContainText('节点没有加载成功：连不上服务器，请检查网络。');
    await world.server.mend();
    await page.getByRole('button', { name: '重试', exact: true }).click();
    await expect(opener(page, 1)).toBeVisible();
  },
});
