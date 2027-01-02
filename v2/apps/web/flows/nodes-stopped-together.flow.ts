import type { Locator } from 'playwright';
import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { atTheNodes, checkIn, later, onlyNodes, openNode, row, statusRequest } from './stage/nodes.ts';
import { contentOf, dayRequest, openAndStay, wholeRequest } from './stage/open-node.ts';
import { listen } from './stage/steps.ts';

/** What is said of so many nodes, and how long ago that was. */
const sentence = (count: number, ago: string): string =>
  `${count} 个节点在 ${ago}几乎同时停止上报，问题可能在面板或它的网络，不在节点。`;

export default flow({
  goal: 'The panel was away, and somebody opens the list right after it is back. All nodes are offline, and a sentence says why that may be.',
  run: async (stage) => {
    const { world, size, picture, named } = stage;
    await onlyNodes(world, [
      ...[1, 2, 3, 4, 5, 6].map((id) => ({ id, name: `节点 ${id}`, secondsAgo: 660 + 7 * id })),
      { id: 7, name: '早就离线', secondsAgo: 86_400 },
      { id: 8, name: '从未使用', secondsAgo: null },
    ]);
    named('GB', 'ms', 'K', 'J', 'VLESS', 'example', 'com');
    const { operator, page } = await atTheNodes(stage);
    const said = await listen(page);
    await page.reload();
    /** The sentence that is seen. The one that is read out is another element. */
    const seenIn = (place: Locator): Locator =>
      place.locator('p:not([role="status"])').filter({ hasText: '几乎同时停止上报' });
    const words = seenIn(page.getByRole('main'));
    /** What it says, in one line: the time in it is a button, which the browser sets apart. */
    const read = async (place = words): Promise<string> =>
      (await place.innerText())
        .replaceAll(/\s+/g, ' ')
        .replaceAll(/(?<=[前，]) /g, '')
        .trim();
    const numbers = page.getByRole('list', { name: '节点概况' }).getByRole('listitem');

    // what is true stays, with the sentence above the list, and it is read out once
    await expect(words).toBeVisible();
    expect(await read()).toBe(sentence(6, '11 分钟前'));
    for (const id of [1, 6, 7]) await expect(row(page, id)).toContainText('离线');
    await expect(numbers).toHaveText(['离线 7', '有问题 1', '正常 0', '已隐藏 0']);
    await operator.hasAnswers();
    const heard = async () => (await said()).filter((text) => text.includes('停止上报'));
    expect(await heard()).toEqual([sentence(6, '11 分钟前')]);
    await picture(page, 'nodes-stopped-together');

    // over a node that covers the list it is said there
    await openAndStay(operator, page, 7);
    await expect(openNode(page).getByRole('heading')).toHaveText('早就离线');
    const over = seenIn(openNode(page));
    if (size.isPhone) {
      await expect(over).toBeInViewport({ ratio: 1 });
      expect(await read(over)).toBe(sentence(6, '11 分钟前'));
      await picture(page, 'nodes-stopped-together-open');
    } else await expect(over).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(openNode(page)).toHaveCount(0);

    // two are back, then two more: it goes when it is no longer so, and the list stays where it is
    const search = page.getByRole('searchbox');
    const place = await search.boundingBox();
    await later(stage, operator, 15, { meanwhile: () => checkIn(world, 1, 2) });
    await expect(numbers.first()).toHaveText('离线 5');
    expect(await read()).toBe(sentence(4, '11 分钟前'));
    await later(stage, operator, 15, { meanwhile: () => checkIn(world, 1, 2, 3, 4) });
    await expect(numbers.first()).toHaveText('离线 3');
    await expect(words).toHaveCount(0);
    expect(await search.boundingBox()).toEqual(place);
    expect(await heard()).toEqual([]);

    // the panel is away while the page is open: it waits for the nodes first, and then says it
    await checkIn(world, 1, 2, 3, 4, 5, 6);
    await later(stage, operator, 15);
    await expect(numbers.first()).toHaveText('离线 1');
    operator.expect(`no answer ${statusRequest}`);
    await operator.hasFiles();
    await world.server.cut();
    await later(stage, operator, 15);
    await later(stage, operator, 11 * 60);
    await world.server.mend();
    await later(stage, operator, 15);
    await expect(page.getByRole('group', { name: '状态更新' })).toHaveText('正在等待节点上报。');
    await expect(words).toHaveCount(0);
    await later(stage, operator, 105);
    await expect(numbers.first()).toHaveText('离线 7');
    expect(await read()).toBe(sentence(6, '13 分钟前'));
    expect(await heard()).toEqual([`6 个节点已离线。${sentence(6, '13 分钟前')}`]);

    // with a node open on a phone it is there together with how old all of that is, and neither hides the last value
    if (!size.isPhone) return;
    await openAndStay(operator, page, 7);
    operator.expect(`no answer ${statusRequest}`, `no answer ${wholeRequest(7)}`, `no answer ${dayRequest(7)}`);
    await world.server.cut();
    for (let time = 0; time < 5; time++) await later(stage, operator, 15);
    const both = openNode(page).getByRole('group', { name: '状态更新' });
    for (const width of [size.width, 320]) {
      await page.setViewportSize({ width, height: size.height });
      await expect(both).toContainText('几乎同时停止上报');
      await expect(both).toContainText('连不上服务器');
      const content = contentOf(page);
      await content.evaluate((element) => {
        element.scrollTo(0, element.scrollHeight);
      });
      const [last, over] = [await content.locator('dl > div').last().boundingBox(), await both.boundingBox()];
      if (!last || !over) throw new Error('the last value or the sentence is not there');
      expect(last.y + last.height, `where the last value ends at ${width}`).toBeLessThanOrEqual(over.y);
      await picture(page, 'nodes-stopped-together-old');
    }
    await world.server.mend();
  },
});
