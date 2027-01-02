import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { atTheNodes, checkIn, fellSilent, later, namesNow, onlyNodes, openNode, opener } from './stage/nodes.ts';

export default flow({
  goal: 'A node stays open for a long time. The list takes its right order all the same, and J and K lead through that.',
  run: async (stage) => {
    const { world } = stage;
    await onlyNodes(
      world,
      [1, 2, 3, 4].map((id) => ({ id, name: `节点 ${id}` })),
    );
    const { operator, page } = await atTheNodes(stage);
    await opener(page, 2).click();
    const name = openNode(page).getByRole('heading');
    await expect(name).toHaveText('节点 2');
    await expect(openNode(page)).toBeFocused();

    // while they are still there, nothing moves
    await later(stage, operator, 15, {
      meanwhile: async () => {
        await checkIn(world, 1, 2, 3);
        await fellSilent(world, 11 * 60, 4);
      },
    });
    await expect(page.getByRole('button', { name: '离线 1', exact: true, includeHidden: true })).toBeAttached();
    expect(await namesNow(page)).toEqual(['节点 1', '节点 2', '节点 3', '节点 4']);
    await later(stage, operator, 60, { meanwhile: () => checkIn(world, 1, 2, 3) });
    await expect.poll(() => namesNow(page)).toEqual(['节点 4', '节点 1', '节点 2', '节点 3']);
    await expect(name).toHaveText('节点 2');

    for (const [key, next] of [
      ['k', '节点 1'],
      ['k', '节点 4'],
      ['j', '节点 1'],
    ] as const) {
      await page.keyboard.press(key);
      await expect(name).toHaveText(next);
    }
  },
});
