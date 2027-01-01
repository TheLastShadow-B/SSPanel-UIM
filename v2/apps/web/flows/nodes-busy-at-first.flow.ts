import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { atTheNodes, later, listRequest, namesNow, onlyNodes, row } from './stage/nodes.ts';

const day = 86_400;

export default flow({
  goal: 'The server is busy when the operator opens the list. A node that has been down for a day stands at the top as soon as the list is there.',
  run: async (stage) => {
    const { world } = stage;
    await onlyNodes(world, [
      { id: 1, name: '一号' },
      { id: 2, name: '二号', secondsAgo: day },
      { id: 3, name: '三号' },
    ]);
    const { operator, page } = await atTheNodes(stage);
    await expect(row(page, 1)).toContainText('在线');

    operator.expect(`503 ${listRequest}`);
    const body = { type: 'about:blank', title: 'busy', status: 503, code: 'unavailable', request_id: null };
    await page.route(
      '**/api/v1/admin/nodes',
      (route) =>
        route.fulfill({
          status: 503,
          // it is asked again after five seconds all the same: a page that asks at once makes it busier
          headers: { 'retry-after': '0' },
          contentType: 'application/problem+json',
          body: JSON.stringify(body),
        }),
      { times: 1 },
    );
    await page.reload();
    await expect(page.getByText('服务器正忙，正在重试。')).toBeVisible();
    await expect(page.locator('[data-row]')).toHaveCount(0);
    await later(stage, operator, 5);
    await expect(row(page, 2)).toContainText('离线');
    expect((await namesNow(page))[0]).toBe('二号');
    await expect(page.getByRole('button', { name: '离线 1', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: '有问题 1', exact: true })).toBeVisible();
    await expect(page.getByRole('group', { name: '状态更新' })).toHaveText('');
  },
});
