import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { atTheNodes, checkIn, later, onlyNodes, openNode, opener, row, statusRequest } from './stage/nodes.ts';
import { count, expectSignInWindow, hearAll, signInAgain, signInWindow } from './stage/steps.ts';

export default flow({
  goal: 'The session ends while a node is open. The operator signs in again over it, and the list goes on.',
  run: async (stage) => {
    const { world, picture, named } = stage;
    await onlyNodes(world, [
      { id: 1, name: '一号' },
      { id: 2, name: '二号' },
    ]);
    named('GB', 'ms', 'K', 'J');
    const { operator, page, login } = await atTheNodes(stage);
    await opener(page, 2).click();
    await expect(openNode(page)).toContainText('在线');

    operator.expect(`401 ${statusRequest}`);
    await later(stage, operator, 61 * 60);
    await expectSignInWindow(page);
    await hearAll(page);
    const asked = count(operator, statusRequest);
    // nothing is asked while the window is open, however long that is
    for (let time = 0; time < 4; time++) await later(stage, operator, 20);
    await hearAll(page);
    expect(count(operator, statusRequest)).toBe(asked);
    await expect(openNode(page)).toBeAttached();

    // closed: the page says what it shows, and does not bring the window back by itself
    await signInWindow(page).getByRole('button', { name: '关闭', exact: true }).click();
    await expect(page.getByRole('status').getByText('登录已失效')).toBeVisible({ visible: !stage.size.isPhone });
    await later(stage, operator, 60);
    await hearAll(page);
    expect(count(operator, statusRequest)).toBe(asked);
    if (stage.size.isPhone) {
      await page.goBack();
      await expect(openNode(page)).toHaveCount(0);
    }
    await picture(page, 'nodes-signed-out');

    await checkIn(world, 1);
    await page.getByRole('button', { name: '重新登录', exact: true }).click();
    await signInAgain(page, login);
    await expect(signInWindow(page)).toHaveCount(0);
    await expect(row(page, 1)).toContainText('在线');
    await expect(row(page, 2)).toContainText('离线');
    await expect(page.getByText('登录已失效')).toHaveCount(0);

    // and on by itself
    await checkIn(world, 2);
    await later(stage, operator, 15);
    await expect(row(page, 2)).toContainText('在线');
  },
});
