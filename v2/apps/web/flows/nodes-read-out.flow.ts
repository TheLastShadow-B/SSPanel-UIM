import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { atTheNodes, checkIn, fellSilent, later, onlyNodes, openNode, opener, row, setVisible } from './stage/nodes.ts';
import { hasNode, openAndStay } from './stage/open-node.ts';
import { listen } from './stage/steps.ts';

export default flow({
  goal: 'Somebody who only hears the list is told when a node goes offline and when it is back, also with a node open, and nothing else.',
  run: async (stage) => {
    const { world, size } = stage;
    await onlyNodes(world, [
      ...[1, 2, 3, 4, 5].map((id) => ({ id, name: `节点 ${id}` })),
      { id: 6, name: '早就离线', secondsAgo: 86_400 },
    ]);
    const { operator, page } = await atTheNodes(stage);
    const said = await listen(page);
    /** What is said about the next answer, in which these have stopped and all others were heard of. */
    const next = async (...silent: readonly number[]): Promise<readonly string[]> => {
      await later(stage, operator, 15, {
        meanwhile: async () => {
          await checkIn(world, 1, 2, 3, 4, 5);
          if (silent.length > 0) await fellSilent(world, 11 * 60, ...silent);
        },
      });
      return said();
    };

    // the first answer is no news
    await page.reload();
    await expect(row(page, 6)).toContainText('离线');
    await operator.hasAnswers();
    expect((await said()).filter((text) => text.includes('节点') || text.includes('离线'))).toEqual([]);
    expect(await next()).toEqual([]);

    expect(await next(2)).toEqual(['节点 2 已离线。']);
    expect(await next(2)).toEqual([]);
    expect(await next(3)).toEqual(['节点 3 已离线。节点 2 恢复在线。']);
    expect(await next()).toEqual(['节点 3 恢复在线。']);

    // with a node open: its name, that of the next one, and what happens to it
    await openAndStay(operator, page, 4);
    const name = openNode(page).getByRole('heading');
    await expect(name).toHaveText('节点 4');
    await expect(openNode(page)).toBeFocused();
    await said();
    await page.keyboard.press('j');
    await expect(name).toHaveText('节点 5');
    await hasNode(operator, 5);
    expect(await said()).toEqual(['节点 5']);
    // that somebody hides it is said too, and of another one it is not
    await setVisible(world, false, 1, 5);
    expect(await next()).toEqual(['节点 5 已隐藏。']);
    expect(await next()).toEqual([]);
    await setVisible(world, true, 1, 5);
    expect(await next()).toEqual([]);
    expect(await next(5)).toEqual(['节点 5 已离线。']);
    // closing it says nothing, neither its name nor the news once more
    await openNode(page)
      .getByRole('button', { name: size.isPhone ? '返回' : '关闭', exact: true })
      .click();
    await expect(openNode(page)).toHaveCount(0);
    await expect(opener(page, 5)).toBeFocused();
    expect(await said()).toEqual([]);
    expect(await next()).toEqual(['节点 5 恢复在线。']);

    // all of them fall silent at once, so they are waited for: that is said, and no node is named
    await later(stage, operator, 15, { meanwhile: () => fellSilent(world, 185, 1, 2, 3, 4, 5) });
    expect(await said()).toEqual(['正在等待节点上报。']);
    expect(await next()).toEqual([]);
  },
});
