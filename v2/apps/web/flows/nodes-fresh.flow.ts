import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { atTheNodes, checkIn, later, lookAway, onlyNodes, row, statusRequest } from './stage/nodes.ts';
import { count, hearAll, hold } from './stage/steps.ts';

export default flow({
  goal: 'The list asks 15 seconds after each answer and never twice at a time, not while nobody sees it, and at once when somebody is back.',
  run: async (stage) => {
    const { world } = stage;
    await onlyNodes(world, [
      { id: 1, name: '一号' },
      { id: 2, name: '二号' },
    ]);
    const { operator, page } = await atTheNodes(stage, { isRemembered: true });
    await expect(row(page, 1)).toContainText('在线');
    const asked = async (): Promise<number> => {
      await hearAll(page);
      return count(operator, statusRequest);
    };
    const answer = () => page.waitForResponse((response) => response.url().endsWith('/nodes/status'));

    await later(stage, operator, 10);
    expect(await asked()).toBe(0);
    await Promise.all([answer(), later(stage, operator, 5)]);
    expect(await asked()).toBe(1);

    // a slow answer: nothing else is asked meanwhile, and the next question comes 15 seconds after it
    const slow = await hold(page, statusRequest);
    await later(stage, operator, 15);
    await slow.asked();
    for (let time = 0; time < 4; time++) await later(stage, operator, 20);
    expect(await asked()).toBe(2);
    const late = answer();
    slow.release();
    await late;
    await later(stage, operator, 10);
    expect(await asked()).toBe(2);
    await Promise.all([answer(), later(stage, operator, 5)]);
    expect(await asked()).toBe(3);

    // an hour in which nobody sees the page, with every timer that goes off in it
    await lookAway(page);
    world.pass(3600_000);
    await operator.browser.clock.runFor(3600_000);
    expect(await asked()).toBe(3);
    await checkIn(world, 1);
    await Promise.all([answer(), lookAway(page, false)]);
    await expect(row(page, 1)).toContainText('在线');
    await expect(row(page, 2)).toContainText('离线');
    expect(await asked()).toBe(4);
    await Promise.all([answer(), later(stage, operator, 15)]);

    // the server asks for a moment: that is no fault, and it gets the time that it wants
    operator.expect(`503 ${statusRequest}`);
    await page.route('**/nodes/status', (route) =>
      route.fulfill({
        status: 503,
        headers: { 'retry-after': '40' },
        contentType: 'application/problem+json',
        body: JSON.stringify({
          type: 'about:blank',
          title: 'busy',
          status: 503,
          code: 'unavailable',
          request_id: null,
        }),
      }),
    );
    await Promise.all([answer(), later(stage, operator, 15)]);
    const before = await asked();
    await later(stage, operator, 30);
    await lookAway(page);
    await lookAway(page, false);
    expect(await asked()).toBe(before);
    const words = page.getByRole('group', { name: '状态更新' });
    await expect(words).toHaveText('');
    await expect(row(page, 1)).toContainText('在线');
    await Promise.all([answer(), later(stage, operator, 10)]);
    // after a minute it is said all the same
    await later(stage, operator, 20);
    await expect(words).toContainText(/^服务器正忙，这是\s*1 分钟前\s*的状态。$/);
    await page.unroute('**/nodes/status');
    await checkIn(world, 1, 2);
    await Promise.all([answer(), later(stage, operator, 40)]);
    await expect(words).toHaveText('');
    await expect(row(page, 2)).toContainText('在线');
  },
});
