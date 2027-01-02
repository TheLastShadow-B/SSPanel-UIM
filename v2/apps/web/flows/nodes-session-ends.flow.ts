import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { atTheNodes, checkIn, later, onlyNodes, openNode, row, statusRequest } from './stage/nodes.ts';
import { dayRequest, openAndStay, wholeRequest } from './stage/open-node.ts';
import { count, expectSignInWindow, hearAll, listen, signInAgain, signInWindow } from './stage/steps.ts';

export default flow({
  goal: 'The session ends while a node is open. The operator signs in again over it, and the list goes on.',
  run: async (stage) => {
    const { world, size, picture, named } = stage;
    await onlyNodes(world, [
      { id: 1, name: '一号' },
      { id: 2, name: '二号' },
    ]);
    named('GB', 'ms', 'K', 'J', 'VLESS', 'example', 'com');
    const { operator, page, login } = await atTheNodes(stage);
    await openAndStay(operator, page, 2);
    await expect(openNode(page)).toContainText('正常');

    operator.expect(`401 ${statusRequest}`, `401 ${wholeRequest(2)}`, `401 ${dayRequest(2)}`);
    await later(stage, operator, 61 * 60);
    await expectSignInWindow(page);
    await hearAll(page);
    const asked = count(operator, statusRequest);
    // nothing is asked while the window is open, however long that is
    for (let time = 0; time < 4; time++) await later(stage, operator, 20);
    await hearAll(page);
    expect(count(operator, statusRequest)).toBe(asked);
    await expect(openNode(page)).toBeAttached();
    // below it the page says what is so, and not that an answer is on its way. It is nothing for a screen reader now
    const words = (size.isPhone ? openNode(page) : page).locator('[aria-label="状态更新"]');
    await expect(words).toHaveText(/^登录已失效，这是\s*1 小时前\s*的状态。$/);
    // and it says so once, not in the list and in the node beside it
    if (!size.isPhone) await expect(page.locator('[aria-label="详情更新"]')).toHaveText('');

    // closed: the page says what it shows, on a phone over the node, and does not bring the window back by itself
    const said = await listen(page);
    await signInWindow(page).getByRole('button', { name: '关闭', exact: true }).click();
    await expect(page.getByRole('status').getByText('登录已失效')).toBeVisible();
    await expect(page.getByRole('button', { name: '重新登录', exact: true })).toBeVisible();
    expect((await said()).filter((text) => text.includes('正在更新'))).toEqual([]);
    await later(stage, operator, 60);
    await hearAll(page);
    expect(count(operator, statusRequest)).toBe(asked);
    await picture(page, 'nodes-signed-out');

    await checkIn(world, 1);
    await page.getByRole('button', { name: '重新登录', exact: true }).click();
    await signInAgain(page, login);
    await expect(signInWindow(page)).toHaveCount(0);
    await expect(row(page, 1)).toContainText('正常');
    await expect(row(page, 2)).toContainText('离线');
    await expect(page.getByText('登录已失效')).toHaveCount(0);

    // and on by itself
    await checkIn(world, 2);
    await later(stage, operator, 15);
    await expect(row(page, 2)).toContainText('正常');
  },
});
