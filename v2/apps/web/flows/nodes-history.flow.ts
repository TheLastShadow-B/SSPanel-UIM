import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { atTheNodes, namesNow, onlyNodes, openNode, opener, row } from './stage/nodes.ts';
import { expectPage } from './stage/steps.ts';

export default flow({
  goal: 'An operator opens a node, goes on to the next, chooses a filter and closes it. "Back" then leaves the list, as it does without all that.',
  run: async (stage) => {
    const { world, size } = stage;
    await onlyNodes(world, [
      ...Array.from({ length: 60 }, (_, index) => ({ id: index + 1, name: `节点 ${index + 1}` })),
      { id: 61, name: '坏节点', secondsAgo: 3600 },
    ]);
    const { page } = await atTheNodes(stage);
    const open = openNode(page);
    const close = open.getByRole('button', { name: size.isPhone ? '返回' : '关闭', exact: true });

    for (const way of ['the button', 'the button, pressed twice', 'Escape', 'back'] as const) {
      await page.goto('/admin/');
      await expectPage(page, '今天');
      await page.goto('/admin/nodes');
      await opener(page, 2).click();
      await expect(open).toBeFocused();
      await page.keyboard.press('j');
      await expect(open.getByRole('heading')).toHaveText('节点 3');
      // a phone has nothing to choose while a node is open: it covers the list
      if (!size.isPhone) {
        await page.getByRole('button', { name: '正常 60', exact: true }).click();
        await expect(page).toHaveURL(/\/admin\/nodes\?open=3&state=fine$|\/admin\/nodes\?state=fine&open=3$/);
        await expect.poll(async () => (await namesNow(page))[0]).toBe('节点 1');
      }

      if (way === 'back') await page.goBack();
      else if (way === 'Escape') await page.keyboard.press('Escape');
      else if (way === 'the button') await close.click();
      else {
        await close.evaluate((button: HTMLElement) => {
          button.click();
          button.click();
        });
      }
      await expect(open).toHaveCount(0);
      await expect(page, way).toHaveURL(size.isPhone ? /\/admin\/nodes$/ : /\/admin\/nodes\?state=fine$/);
      await expect.poll(async () => (await namesNow(page))[0], way).toBe(size.isPhone ? '坏节点' : '节点 1');
      await page.goBack();
      await expectPage(page, '今天');
    }

    // a link to a node far down: its row is there when the list is, and not once more when somebody has gone elsewhere
    await page.goto('/admin/nodes?open=40');
    await expect(open.getByRole('heading')).toHaveText('节点 40');
    if (!size.isPhone) {
      await expect(row(page, 40)).toBeInViewport({ ratio: 1 });
      await page.mouse.move(400, 400);
      await page.mouse.wheel(0, -5000);
      await expect.poll(() => page.evaluate('scrollY')).toBe(0);
      await expect(row(page, 40)).not.toBeInViewport();
    }
    await close.click();
    await expect(opener(page, 40)).toBeFocused();
    await expect(row(page, 40)).toBeInViewport({ ratio: 1 });
  },
});
