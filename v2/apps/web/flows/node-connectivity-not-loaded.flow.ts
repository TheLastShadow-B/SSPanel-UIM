import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { expectDay, groupOf, measuresGroup, type MadeUpTarget } from './stage/node-day.ts';
import { atTheNodes, checkIn, later, onlyNodes, openNode, statusRequest } from './stage/nodes.ts';
import { dayRequest, factsSeen, factsToSee, hasNode, measuredAgain, part } from './stage/open-node.ts';
import { count, hold, keepsRequests } from './stage/steps.ts';

const group = 95;
const targets: readonly MadeUpTarget[] = [
  { id: 1021, carrier: 'telecom', label: '北京电信' },
  { id: 1022, carrier: 'unicom', label: '广州联通' },
  { id: 1023, carrier: 'mobile', label: '广州移动' },
];

export default flow({
  goal: 'The last 24 hours of a node cannot be had for a while, because the panel is busy or away: the rest of the node stays, and they come by themselves.',
  run: async (stage) => {
    const { world } = stage;
    await onlyNodes(
      world,
      [1, 2].map((id) => ({ id, name: `香港 0${id}` })),
    );
    await groupOf(world, group, targets);
    for (const id of [1, 2]) {
      await measuresGroup(world, id, group, targets, [{ carrier: 'unicom', state: 'red', from: 200, to: 100 }]);
    }
    const { operator, page } = await atTheNodes(stage);
    const open = openNode(page);
    const content = open.getByRole('tabpanel');
    const pass = (seconds: number): Promise<void> =>
      later(stage, operator, seconds, {
        meanwhile: async () => {
          await checkIn(world, 1, 2);
          await measuredAgain(world, 1, 2);
        },
      });
    /** Everything around the part is as ever. */
    const expectRest = async (id: number): Promise<void> => {
      await expect(open.getByRole('heading')).toHaveText(`香港 0${id}`);
      await expect(open.locator('[data-slot="state"]')).toBeVisible();
      await expect(open.getByRole('tab')).toHaveText(['概览', '设置', '连通性']);
    };

    // busy, once: no fault, no button, and it asks again by itself
    operator.expect(`503 ${dayRequest(1)}`);
    await page.route(
      '**/api/v1/admin/nodes/1/connectivity',
      (route) =>
        route.fulfill({
          status: 503,
          contentType: 'application/problem+json',
          headers: { 'retry-after': '20' },
          body: JSON.stringify({
            ...{ type: 'about:blank', title: '', status: 503, request_id: null, code: 'unavailable' },
          }),
        }),
      { times: 1 },
    );
    await keepsRequests(page);
    await page.goto('/admin/nodes?open=1&part=connectivity');
    await expect(content).toHaveText('服务器正忙，正在重试。');
    await expect(open.getByRole('button', { name: '重试' })).toHaveCount(0);
    await expect(open.getByRole('alert')).toHaveCount(0);
    await expectRest(1);
    await pass(15);
    expect(count(operator, dayRequest(1))).toBe(1);
    await pass(15);
    await expectDay(page, world, 1);

    // the panel goes away while they are on their way, and for a minute
    const day = await hold(page, dayRequest(2));
    await page.keyboard.press('j');
    await day.asked();
    await expect(content).toHaveText('加载中…');
    await expect.poll(() => count(operator, 'GET /api/v1/admin/nodes/2')).toBeGreaterThan(0);
    await operator.hasFiles();
    operator.expect(`no answer ${dayRequest(2)}`, `no answer ${statusRequest}`, 'no answer GET /api/v1/admin/nodes/2');
    await world.server.cut();
    day.release();
    for (const seconds of [1, 2, 2]) await later(stage, operator, seconds);
    await expect(content).toContainText('线路记录没有加载成功：连不上服务器，请检查网络。');
    await expect(content.getByRole('button', { name: '重试' })).toBeVisible();
    await expect(open.getByRole('img')).toHaveCount(0);
    await expectRest(2);
    await pass(60);
    await expect(content.getByRole('button', { name: '重试' })).toBeVisible();
    await world.server.mend();
    await pass(15);
    await expectDay(page, world, 2);
    await expect(open.getByRole('alert')).toHaveCount(0);

    // what was known of the rest is as good as before
    await part(page, '概览').click();
    await hasNode(operator, 2);
    const wanted = await factsToSee(world);
    await expect.poll(() => factsSeen(page)).toEqual(wanted.get('2'));
  },
});
