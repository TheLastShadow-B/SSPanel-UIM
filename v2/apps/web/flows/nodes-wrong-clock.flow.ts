import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { atTheNodes, onlyNodes, openNode, row } from './stage/nodes.ts';

const minute = 60_000;

export default flow({
  goal: 'The clock of the computer is ten minutes wrong. The page still says rightly when a node was last heard of.',
  run: async (stage) => {
    const { world } = stage;
    await onlyNodes(world, [
      { id: 1, name: '一号', secondsAgo: 4 * 60 + 10 },
      { id: 2, name: '二号' },
    ]);
    const { operator, page } = await atTheNodes(stage);
    await expect(row(page, 1)).toContainText('上报中断');
    for (const wrong of [0, 10 * minute, -10 * minute]) {
      await operator.browser.clock.setSystemTime(Date.now() + world.ahead() + wrong);
      await page.goto('/admin/nodes?open=1');
      // the flow itself takes some seconds, and on a slow machine more than a minute
      await expect(openNode(page), `wrong by ${wrong / minute} minutes`).toContainText(/最后上报\s*[4-6] 分钟前/);
    }
  },
});
