import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { atTheNodes, onlyNodes, openNode, opener } from './stage/nodes.ts';

export default flow({
  goal: 'The window gets narrower and wider while a node is open, as when a tablet is turned. The keyboard stays in the node.',
  run: async (stage) => {
    const { world, size } = stage;
    const ids = [1, 2, 3, 4];
    await onlyNodes(
      world,
      ids.map((id) => ({ id, name: `节点 ${id}` })),
    );
    const { page } = await atTheNodes(stage);
    const turnTo = (width: number): Promise<void> => page.setViewportSize({ width, height: size.height });
    const button = (name: string) => openNode(page).getByRole('button', { name, exact: true });
    const title = openNode(page).getByRole('heading');

    await turnTo(1280);
    await opener(page, 1).click();
    await expect(openNode(page)).toBeFocused();
    // the button that closes the node is another one where the node covers the list
    for (const [width, before, after] of [
      [1024, '关闭', '返回'],
      [1280, '返回', '关闭'],
    ] as const) {
      await button(before).focus();
      await expect(button(before)).toBeFocused();
      await turnTo(width);
      await expect(button(after)).toBeVisible();
      await expect(openNode(page).and(page.locator(':focus, :focus-within')), `the keyboard at ${width}`).toBeVisible();
      await page.keyboard.press('j');
      await expect(title).toHaveText(width === 1024 ? '节点 2' : '节点 3');
    }
    // and from the list into the node that covers it
    await opener(page, 4).focus();
    await turnTo(1024);
    await expect(openNode(page)).toBeFocused();
    await page.keyboard.press('k');
    await expect(title).toHaveText('节点 2');
    await page.keyboard.press('Escape');
    await expect(opener(page, 2)).toBeFocused();
  },
});
