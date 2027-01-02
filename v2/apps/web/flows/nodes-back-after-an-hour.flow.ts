import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { atTheNodes, checkIn, lookAway, onlyNodes, row, statusRequest } from './stage/nodes.ts';
import { hold } from './stage/steps.ts';

const hour = 3600_000;

export default flow({
  goal: 'The operator comes back to the page after an hour and the line is slow. The list says how old it is, and then how things are.',
  run: async (stage) => {
    const { world, picture, named } = stage;
    await onlyNodes(world, [
      { id: 1, name: '一号' },
      { id: 2, name: '二号' },
      { id: 3, name: '三号' },
      { id: 4, name: '四号' },
    ]);
    named('GB', 'ms');
    const { operator, page } = await atTheNodes(stage, { isRemembered: true });
    await expect(row(page, 1)).toContainText('正常');
    const words = page.getByRole('group', { name: '状态更新' });
    await expect(words).toHaveText('');

    await operator.hasAnswers();
    await lookAway(page);
    world.pass(hour);
    await operator.browser.clock.runFor(hour);
    const slow = await hold(page, statusRequest);
    await lookAway(page, false);
    await slow.asked();
    await expect(words).toHaveText(/^正在更新，这是\s*1 小时前\s*的状态。$/);
    await expect(row(page, 1)).toContainText('正常');
    await picture(page, 'nodes-old');

    // three of them stopped while nobody looked. That is no reason to wait for them
    await checkIn(world, 4);
    slow.release();
    await expect(words).toHaveText('');
    for (const id of [1, 2, 3]) await expect(row(page, id)).toContainText('离线');
    await expect(row(page, 4)).toContainText('正常');
    await expect(page.getByRole('button', { name: '离线 3', exact: true })).toBeVisible();
  },
});
