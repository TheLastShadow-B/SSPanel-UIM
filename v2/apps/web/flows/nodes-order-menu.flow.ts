import type { Locator } from 'playwright';
import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { atTheNodes, namesNow, onlyNodes, toolsButton } from './stage/nodes.ts';

export default flow({
  goal: 'A narrow list has its order in a menu. It closes after the choice, and the keyboard goes on from its button.',
  run: async (stage) => {
    const { world, size } = stage;
    await onlyNodes(world, [
      { id: 1, name: '节点 1', users: 5 },
      { id: 2, name: '节点 2', users: 9 },
      { id: 3, name: '节点 3', users: 7 },
    ]);
    const { page } = await atTheNodes(stage);
    // a computer has the menu too, once its window is narrow
    if (!size.isPhone) await page.setViewportSize({ width: 600, height: size.height });
    const press = (one: Locator): Promise<void> => (size.isPhone ? one.tap() : one.click());
    await press(toolsButton(page));

    const order = page.getByRole('button', { name: /^排序/ });
    const menu = page.getByRole('menu');
    for (const [choose, choice, names] of [
      [press, '人数，从高到低', ['节点 2', '节点 3', '节点 1']],
      [(one: Locator) => one.press('Enter'), '名称，从高到低', ['节点 3', '节点 2', '节点 1']],
      [(one: Locator) => one.press('Space'), '人数，从低到高', ['节点 1', '节点 3', '节点 2']],
      // the one that is chosen already
      [press, '人数，从低到高', ['节点 1', '节点 3', '节点 2']],
    ] as const) {
      await choose(order);
      await expect(menu.and(page.locator(':focus-within'))).toBeVisible();
      await choose(menu.getByRole('menuitemradio', { name: choice, exact: true }));
      await expect(menu).toHaveCount(0);
      await expect.poll(() => namesNow(page), choice).toEqual(names);
      await expect(order).toBeFocused();
      await page.keyboard.press('/');
      await expect(page.getByRole('searchbox')).toBeFocused();
    }
  },
});
