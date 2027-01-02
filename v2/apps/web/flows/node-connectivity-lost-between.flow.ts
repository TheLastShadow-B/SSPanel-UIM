import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { expectDay, groupOf, measuresGroup, type MadeUpTarget } from './stage/node-day.ts';
import { atTheNodes, checkIn, later, onlyNodes, openNode, statusRequest } from './stage/nodes.ts';
import { dayRequest, hasNode, measuredAgain, wholeRequest } from './stage/open-node.ts';
import { count, keepsRequests, listen } from './stage/steps.ts';

const group = 97;
const targets: readonly MadeUpTarget[] = [
  { id: 1041, carrier: 'telecom', label: '北京电信' },
  { id: 1042, carrier: 'unicom', label: '广州联通' },
  { id: 1043, carrier: 'mobile', label: '广州移动' },
];

export default flow({
  goal: 'The connection is lost while a node is opened, and is back before the list asks again: what is missing comes by itself, and is asked for no more than once with each answer of the list.',
  run: async (stage) => {
    const { world } = stage;
    await onlyNodes(world, [{ id: 1, name: '香港 01' }]);
    await groupOf(world, group, targets);
    await measuresGroup(world, 1, group, targets, [{ carrier: 'unicom', state: 'red', from: 200, to: 100 }]);
    const { operator, page } = await atTheNodes(stage);
    const content = openNode(page).getByRole('tabpanel');

    // only the questions about this node are lost, so the list never notices, however long this takes
    let isLost = true;
    operator.expect(`no answer ${wholeRequest(1)}`, `no answer ${dayRequest(1)}`);
    await page.route(/\/api\/v1\/admin\/nodes\/1(\/connectivity)?$/, (route) =>
      isLost ? route.abort('connectionfailed') : route.fallback(),
    );
    await keepsRequests(page);
    await page.goto('/admin/nodes?open=1&part=connectivity');
    await expect.poll(() => count(operator, dayRequest(1))).toBeGreaterThan(0);
    for (const seconds of [1, 2, 2]) await later(stage, operator, seconds);
    await expect(content).toContainText('线路记录没有加载成功：连不上服务器，请检查网络。');

    // it stays lost: with each answer of the list one question more, and nobody hears of it again
    const said = await listen(page);
    const asked = (): readonly number[] =>
      [statusRequest, dayRequest(1), wholeRequest(1)].map((request) => count(operator, request));
    // in one line, because a report shows only the first lines of a difference
    const inWords = ([list, day, whole]: readonly number[]): string =>
      `questions: list ${list}, last 24 hours ${day}, node ${whole}`;
    const before = asked();
    for (const atLeast of [1, 2, 3]) {
      await later(stage, operator, 15);
      const more = asked().map((now, index) => now - (before[index] ?? 0));
      expect(more[0]).toBeGreaterThanOrEqual(atLeast);
      expect(inWords(more)).toBe(inWords(more.map(() => more[0] ?? 0)));
    }
    expect(await said()).toEqual([]);
    await expect(content.getByRole('button', { name: '重试' })).toBeVisible();

    isLost = false;
    await later(stage, operator, 15, {
      meanwhile: async () => {
        await checkIn(world, 1);
        await measuredAgain(world, 1);
      },
    });
    await hasNode(operator, 1);
    await expectDay(page, world, 1);
    await expect(openNode(page).getByRole('alert')).toHaveCount(0);
  },
});
