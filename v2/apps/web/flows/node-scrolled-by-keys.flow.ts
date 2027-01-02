import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { atTheNodes, onlyNodes, openNode, opener } from './stage/nodes.ts';
import { contentOf, hasNode, measured, troublesSeen } from './stage/open-node.ts';
import { listen } from './stage/steps.ts';

export default flow({
  goal: 'Somebody without a pointer opens a node and reads it to its end at once, without looking for a place from which the keys scroll it.',
  run: async (stage) => {
    const { world, size } = stage;
    // the list is longer than the window too, and must not move
    await onlyNodes(
      world,
      Array.from({ length: 30 }, (_, index) => ({ id: index + 1, name: `香港 ${String(index + 1).padStart(2, '0')}` })),
    );
    for (const id of [1, 2]) {
      await measured(
        world,
        id,
        [60, 100, 140, 180, 220, 260].map((from) => ({ carrier: 'unicom', state: 'red', from, to: from - 20 })),
      );
    }
    const { operator, page } = await atTheNodes(stage);
    await page.setViewportSize({ width: size.width, height: 560 });
    const [open, content] = [openNode(page), contentOf(page)];
    const top = (): Promise<number> => content.evaluate(({ scrollTop }) => scrollTop);
    const left = (): Promise<number> =>
      content.evaluate(({ scrollHeight, clientHeight, scrollTop }) => scrollHeight - clientHeight - scrollTop);
    const said = await listen(page);
    await opener(page, 1).focus();
    await page.keyboard.press('Enter');
    await expect(open).toBeFocused();
    await hasNode(operator, 1);
    await expect.poll(async () => (await troublesSeen(page)).length).toBe(5);
    expect(await left()).toBeGreaterThan(200);
    const listAt = await page.evaluate('scrollY');

    for (const [down, up, least] of [
      ['End', 'Home', 200],
      ['PageDown', 'PageUp', 200],
      ['ArrowDown', 'ArrowUp', 20],
      ['Space', 'Shift+Space', 200],
    ] as const) {
      await page.keyboard.press(down);
      await expect.poll(top, down).toBeGreaterThanOrEqual(least);
      if (down === 'End') {
        await expect.poll(left).toBeLessThanOrEqual(1);
        await expect(content.locator('dl > div').last()).toBeInViewport({ ratio: 1 });
      }
      await page.keyboard.press(up);
      await expect.poll(top, up).toBe(0);
    }
    // the node has the keyboard all the time, and nothing was said for that
    await expect(open).toBeFocused();
    expect(await page.evaluate('scrollY')).toBe(listAt);
    await said();

    // on to the next one from the end: its name is said, and it begins at its top
    await page.keyboard.press('End');
    await page.keyboard.press('j');
    await expect(open.getByRole('heading')).toHaveText('香港 02');
    await hasNode(operator, 2);
    await expect.poll(top).toBe(0);
    expect(await said()).toEqual(['香港 02']);
    await expect(open).toBeFocused();

    // from a button above the text too, and there the space bar presses it
    await open.getByRole('button', { name: size.isPhone ? '返回' : '关闭', exact: true }).focus();
    await page.keyboard.press('PageDown');
    await expect.poll(top).toBeGreaterThan(200);
    await page.keyboard.press('Space');
    await expect(open).toHaveCount(0);
  },
});
