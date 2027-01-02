import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { atTheNodes, onlyNodes, openNode, opener, row } from './stage/nodes.ts';
import { contentOf, hasNode } from './stage/open-node.ts';

export default flow({
  goal: 'Somebody opens a node with the pointer and goes on with the keys at once, also when another node was open already. No key is lost.',
  run: async (stage) => {
    const { world, size } = stage;
    await onlyNodes(
      world,
      [1, 2, 3, 4, 5, 6].map((id) => ({ id, name: `节点 ${id}` })),
    );
    const { operator, page } = await atTheNodes(stage);
    const name = openNode(page).getByRole('heading');
    await page.setViewportSize({ width: size.width, height: 320 });

    // a slow computer: the node is there, and the browser has drawn nothing since
    await page.evaluate(`(() => {
      const draw = requestAnimationFrame;
      const held = [];
      globalThis.requestAnimationFrame = (then) => held.push(then);
      globalThis.drawAgain = () => {
        globalThis.requestAnimationFrame = draw;
        for (const then of held) draw(then);
      };
    })()`);
    await opener(page, 1).click();
    await expect(name).toHaveText('节点 1');
    await page.keyboard.press('j');
    await expect(name).toHaveText('节点 2');
    await page.evaluate('drawAgain()');
    await hasNode(operator, 2);
    await expect(openNode(page)).toBeFocused();

    // another one, from the list beside it. The row can be pressed anywhere, and most of it is no button
    if (size.isPhone) return;
    for (const pressed of [opener(page, 4), row(page, 4).locator('[data-slot="state"]')]) {
      await pressed.click();
      await expect(name).toHaveText('节点 4');
      await page.keyboard.press('j');
      await expect(name).toHaveText('节点 5');
      await hasNode(operator, 5);
      await page.keyboard.press('End');
      await expect.poll(() => contentOf(page).evaluate(({ scrollTop }) => scrollTop)).toBeGreaterThan(0);
    }
    // who goes back to the list has the keyboard there, whatever changes in the node
    await opener(page, 5).focus();
    await page.keyboard.press('ArrowDown');
    await expect(opener(page, 6)).toBeFocused();
    await expect(name).toHaveText('节点 5');
  },
});
