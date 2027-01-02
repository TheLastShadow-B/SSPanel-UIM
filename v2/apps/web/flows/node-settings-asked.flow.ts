import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { expectSettings, settingsToSee } from './stage/node-settings.ts';
import { atTheNodes, checkIn, later, onlyNodes, openNode, opener } from './stage/nodes.ts';
import { dayRequest, part, wholeRequest } from './stage/open-node.ts';
import { count, hearAll, hold, keepsRequests } from './stage/steps.ts';

const ids = [1, 2, 3, 4];
const config = (port: number): string => JSON.stringify({ offset_port_user: port, security: 'tls' });

export default flow({
  goal: 'The panel is busy, fails or is slow when somebody wants to see the settings of a node: each looks different, and nothing of another node is shown. A setting that is changed meanwhile is seen after a minute.',
  run: async (stage) => {
    const { world } = stage;
    await onlyNodes(
      world,
      ids.map((id) => ({ id, name: `香港 0${id}`, row: { custom_config: config(1000 + id) } })),
    );
    const { operator, page } = await atTheNodes(stage);
    const open = openNode(page);
    const refuse = async (id: number, status: 500 | 503, times: number): Promise<void> => {
      operator.expect(`${status} ${wholeRequest(id)}`);
      const code = status === 503 ? 'unavailable' : 'internal_error';
      await page.route(
        `**/api/v1/admin/nodes/${id}`,
        (route) =>
          route.fulfill({
            status,
            contentType: 'application/problem+json',
            headers: status === 503 ? { 'retry-after': '20' } : {},
            body: JSON.stringify({ type: 'about:blank', title: '', status, code, request_id: null }),
          }),
        { times },
      );
      await keepsRequests(page);
    };
    const expectNode = async (id: number): Promise<void> => {
      await expect(open.getByRole('heading')).toHaveText(`香港 0${id}`);
      await expectSettings(page, String(id), (await settingsToSee(world)).get(String(id)));
    };
    const pass = (seconds: number, meanwhile?: () => Promise<unknown>): Promise<void> =>
      later(stage, operator, seconds, {
        meanwhile: async () => {
          await checkIn(world, ...ids);
          await meanwhile?.();
        },
      });

    // busy: no fault, and it asks again by itself
    await refuse(1, 503, 1);
    await opener(page, 1).click();
    await part(page, '设置').click();
    await expect(open.getByText('服务器正忙，正在重试。')).toHaveCount(1);
    await expect(open.getByRole('button', { name: '重试' })).toHaveCount(0);
    await expect(open.locator('dl')).toHaveCount(0);
    await pass(21);
    await expectNode(1);

    // it fails, also when the page tries again, and then not any more
    await refuse(2, 500, 3);
    await page.keyboard.press('j');
    for (const seconds of [1, 2]) await later(stage, operator, seconds);
    await expect(open).toContainText('节点设置没有加载成功');
    await expect(open.locator('dl')).toHaveCount(0);
    await open.getByRole('button', { name: '重试' }).click();
    await expectNode(2);

    // the answer is slow, and somebody goes on to the next one: what comes late is not shown there
    const slow = await hold(page, wholeRequest(3));
    await page.keyboard.press('j');
    await slow.asked();
    await expect(open.getByText('加载中…')).toHaveCount(1);
    await expect(open.locator('dl')).toHaveCount(0);
    await page.keyboard.press('j');
    await expectNode(4);
    slow.release();
    await hearAll(page);
    await operator.hasAnswers();
    await expectNode(4);

    // it is changed while it is open
    await pass(61, () =>
      world.database
        .unit()
        .updateTable('node')
        .set({ custom_config: config(2004) })
        .where('id', '=', '4')
        .execute(),
    );
    await expectNode(4);
    await expect(open.getByText('2004', { exact: true })).toBeVisible();

    // the last 24 hours are a lot of work for the panel, and nothing of them is here
    expect([2, 3, 4].map((id) => count(operator, dayRequest(id)))).toEqual([0, 0, 0]);
  },
});
