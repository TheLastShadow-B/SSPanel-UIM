import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { atTheNodes, expectAllNodes, onlyNodes, openNode, opener } from './stage/nodes.ts';

export default flow({
  goal: 'Nodes have names with markup, with 80 letters, the same name, or none that can be seen: each can be read, and told from the others.',
  run: async (stage) => {
    const { world, size, picture, named } = stage;
    const markup = '<img src="/x" onerror="alert(1)"><b>粗体</b> &amp;';
    const long = '很长很长的名字'.repeat(12).slice(0, 80);
    await onlyNodes(world, [
      { id: 1, name: markup },
      { id: 2, name: long, users: 9 },
      { id: 3, name: '同名' },
      { id: 4, name: '同名' },
      { id: 5, name: '   ' },
      // a space without a width, a joiner and a mark for the direction
      { id: 6, name: '\u200b\u2060\u200e' },
    ]);
    named('GB', 'ms', 'K', 'J', 'VLESS', 'example', 'com', markup);
    const { operator, page } = await atTheNodes(stage);
    await expectAllNodes(page, stage);
    await expect(opener(page, 3)).toHaveText(size.isPhone ? /^同名 #3/ : '同名 #3');
    await expect(opener(page, 4)).toHaveText(size.isPhone ? /^同名 #4/ : '同名 #4');
    for (const id of [5, 6]) {
      await expect(opener(page, id)).toHaveText(size.isPhone ? new RegExp(`^未命名 #${id}`) : `未命名 #${id}`);
    }
    expect(await page.locator('main img, main b').count()).toBe(0);
    // nothing makes the page wider than the window
    await operator.hasFiles();
    const tooWide = () => page.evaluate('document.documentElement.scrollWidth - innerWidth');
    await expect.poll(tooWide).toBeLessThanOrEqual(0);
    await picture(page, 'nodes-odd-names');

    // what is cut off in the list can be read in full where the node is open
    await opener(page, 2).click();
    const name = openNode(page).getByRole('heading');
    await expect(name).toHaveText(long);
    await expect.poll(() => name.evaluate((one) => one.scrollWidth - one.clientWidth)).toBeLessThanOrEqual(1);
    // it has the whole width, and no room is kept free beside it for what only a pointer brings up
    const margin = (): Promise<number> =>
      name.evaluate((one) => {
        const panel = one.closest('[data-slot="side-panel"]');
        return (panel?.getBoundingClientRect().right ?? 0) - one.getBoundingClientRect().right;
      });
    await expect.poll(margin).toBe(size.isPhone ? 24 : 32);
    await picture(page, 'nodes-long-name');
    await page.goBack();
    await opener(page, 6).click();
    await expect(name).toHaveText('未命名 #6');
    await page.goBack();
    await opener(page, 1).click();
    await expect(name).toHaveText(markup);
    expect(await openNode(page).locator('img, b').count()).toBe(0);
  },
});
