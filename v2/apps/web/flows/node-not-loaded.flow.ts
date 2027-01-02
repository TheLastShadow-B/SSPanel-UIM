import type { Page } from 'playwright';
import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { atTheNodes, checkIn, deleteNode, later, onlyNodes, openNode, opener, statusRequest } from './stage/nodes.ts';
import {
  dayRequest,
  factsSeen,
  factsToSee,
  hasNode,
  measured,
  measuredAgain,
  troublesSeen,
  wholeRequest,
} from './stage/open-node.ts';
import { count, hold, keepsRequests } from './stage/steps.ts';

/** The panel refuses this so many times. */
async function refuse(page: Page, path: string, status: 500 | 503, times: number): Promise<void> {
  await page.route(
    `**/api/v1/admin/nodes/${path}`,
    (route) =>
      route.fulfill({
        status,
        contentType: 'application/problem+json',
        ...(status === 503 && { headers: { 'retry-after': '20' } }),
        body: JSON.stringify({
          ...{ type: 'about:blank', title: '', status, request_id: null },
          code: status === 503 ? 'unavailable' : 'internal_error',
        }),
      }),
    { times },
  );
  await keepsRequests(page);
}

export default flow({
  goal: 'The panel is busy, fails or is away when a node is opened, or the node is gone: each looks different, the list stays, and it goes on by itself where it can.',
  run: async (stage) => {
    const { world, size } = stage;
    await onlyNodes(
      world,
      [1, 2, 3, 4].map((id) => ({ id, name: `香港 0${id}` })),
    );
    for (const id of [1, 2, 3]) await measured(world, id, [{ carrier: 'unicom', state: 'red', from: 200, to: 100 }]);
    const { operator, page } = await atTheNodes(stage);
    const open = openNode(page);
    /** So long that the list asks again. Nothing happens to the nodes meanwhile. */
    const pass = (seconds: number): Promise<void> =>
      later(stage, operator, seconds, {
        meanwhile: async () => {
          await checkIn(world, 1, 2, 3, 4);
          await measuredAgain(world, 1, 2, 3);
        },
      });
    /** The page tries each of its two questions three times, the second of them a moment later than the first. */
    const triesAgain = async (): Promise<void> => {
      for (const seconds of [1, 2, 2]) await later(stage, operator, seconds);
    };
    const isWhole = async (id: number): Promise<void> => {
      const wanted = await factsToSee(world);
      await expect.poll(() => factsSeen(page)).toEqual(wanted.get(String(id)));
      await expect.poll(() => troublesSeen(page)).toEqual([expect.stringMatching(/联通中断，\d+ 分钟$/)]);
    };

    // busy: no fault, and it asks again after the time that the answer names
    operator.expect(`503 ${wholeRequest(1)}`, `503 ${dayRequest(1)}`);
    await refuse(page, '1', 503, 1);
    await refuse(page, '1/connectivity', 503, 1);
    await opener(page, 1).click();
    await expect(open.getByText('服务器正忙，正在重试。')).toHaveCount(2);
    await expect(open).toContainText(/最后上报.*没有问题|没有问题.*最后上报/s);
    await expect(open.getByRole('button', { name: '重试' })).toHaveCount(0);
    await pass(15);
    expect([count(operator, wholeRequest(1)), count(operator, dayRequest(1))]).toEqual([1, 1]);
    await pass(15);
    await isWhole(1);

    // what is known stays when the next question fails, and how old it is stands over it, until an answer comes again
    operator.expect(`500 ${wholeRequest(1)}`);
    await refuse(page, '1', 500, 1);
    const age = page.getByRole('group', { name: size.isPhone ? '状态更新' : '详情更新' });
    await expect(age).toHaveText('');
    await pass(61);
    await expect(age).toHaveText(/^状态没有更新成功，这是\s*\d+ (秒|分钟)前\s*的状态。$/);
    await expect(age).toBeInViewport({ ratio: 1 });
    await isWhole(1);
    await pass(61);
    await expect(age).toHaveText('');

    // it fails, also when the page tries again, and then not any more
    operator.expect(`500 ${wholeRequest(2)}`, `500 ${dayRequest(2)}`);
    await refuse(page, '2', 500, 3);
    await refuse(page, '2/connectivity', 500, 3);
    await page.keyboard.press('j');
    await expect(open.getByRole('heading')).toHaveText('香港 02');
    await triesAgain();
    await expect(open).toContainText('节点详情没有加载成功');
    await expect(open).toContainText('线路记录没有加载成功');
    await expect(open).toContainText(/最后上报.*人数/s);
    await open.getByRole('button', { name: '重试' }).first().click();
    await open.getByRole('button', { name: '重试' }).last().click();
    await isWhole(2);

    // the server goes away before it has answered, and what is missing comes as soon as it is back
    operator.expect(`no answer ${wholeRequest(3)}`, `no answer ${dayRequest(3)}`, `no answer ${statusRequest}`);
    await operator.hasFiles();
    await operator.hasAnswers();
    await world.server.cut();
    await page.keyboard.press('j');
    await expect(open.getByRole('heading')).toHaveText('香港 03');
    await triesAgain();
    await expect(open).toContainText('节点详情没有加载成功');
    await expect(open).toContainText('线路记录没有加载成功');
    await pass(15);
    await world.server.mend();
    await pass(15);
    await isWhole(3);

    // the list does not know yet that it was deleted
    operator.expect(`404 ${wholeRequest(4)}`);
    await hold(page, dayRequest(4));
    const status = await hold(page, statusRequest);
    await deleteNode(world, 4);
    await page.keyboard.press('j');
    await expect(open).toContainText('这个节点已被删除。');
    await expect(open.getByRole('heading')).toHaveText('香港 04');
    await expect(open.getByRole('tab')).toHaveCount(0);
    await expect(opener(page, 1)).toBeAttached();
    status.release();
    await page.keyboard.press('k');
    await hasNode(operator, 3);
    await isWhole(3);
  },
});
