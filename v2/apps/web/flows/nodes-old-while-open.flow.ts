import type { Locator } from 'playwright';
import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { atTheNodes, checkIn, later, onlyNodes, openNode, statusRequest } from './stage/nodes.ts';
import { contentOf, dayRequest, measured, measuredAgain, openAndStay, wholeRequest } from './stage/open-node.ts';

/** Nothing lies over the middle of it. */
const isOnTop = (one: Locator): Promise<boolean> =>
  one.evaluate((element) => {
    const { left, top, width, height } = element.getBoundingClientRect();
    return element.contains(element.ownerDocument.elementFromPoint(left + width / 2, top + height / 2));
  });

export default flow({
  goal: 'The server is away while a node is open. Whoever sees or hears the node is told how old its state is, wherever it is scrolled to, also where the node covers the list.',
  run: async (stage) => {
    const { world, size, picture, named } = stage;
    await onlyNodes(world, [
      { id: 1, name: '一号' },
      { id: 2, name: '二号' },
    ]);
    // so much was wrong with it that it is longer than a phone
    const troubles = [0, 1, 2, 3, 4, 5].map((index) => ({
      ...({ carrier: 'unicom', state: 'red' } as const),
      ...{ from: 60 + index * 40, to: 40 + index * 40 },
    }));
    await measured(world, 2, troubles);
    named('GB', 'ms', 'K', 'J', 'VLESS', 'example', 'com');
    const { operator, page } = await atTheNodes(stage);
    await openAndStay(operator, page, 2);
    await expect(openNode(page)).toContainText('没有问题。');
    // as a screen reader finds it: what lies behind a node that covers the list is not there for it
    const words = page.getByRole('group', { name: '状态更新' });
    await expect(words).toHaveText('');

    operator.expect(`no answer ${statusRequest}`, `no answer ${wholeRequest(2)}`, `no answer ${dayRequest(2)}`);
    await operator.hasFiles();
    await world.server.cut();
    for (let time = 0; time < 5; time++) await later(stage, operator, 15);
    for (const width of size.isPhone ? [size.width] : [size.width, 1024]) {
      await page.setViewportSize({ width, height: size.height });
      await expect(words).toHaveCount(1);
      await expect(words.getByRole('status')).toHaveText(/^连不上服务器，这是\s*1 分钟前\s*的状态。$/);
      // and nobody is told twice, beside the list and in the node
      await expect(page.getByRole('status').filter({ hasText: '连不上服务器' })).toHaveCount(1);
      const content = contentOf(page);
      for (const end of [false, true]) {
        await content.evaluate((element, isEnd) => {
          element.scrollTo(0, isEnd ? element.scrollHeight : 0);
        }, end);
        await expect(words).toBeInViewport({ ratio: 1 });
        await expect.poll(() => isOnTop(words), `the sentence can be seen at ${width}`).toBe(true);
      }
      // it does not hide the last value from anybody
      await expect.poll(() => isOnTop(content.locator('dl > div').last().locator('dd'))).toBe(true);
      await picture(page, 'nodes-open-server-away');
    }

    await world.server.mend();
    await checkIn(world, 1, 2);
    await measuredAgain(world, 2);
    await later(stage, operator, 15);
    await expect(words).toHaveText('');
    await expect(openNode(page)).toContainText('没有问题。');
  },
});
