import type { Page } from 'playwright';
import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { atTheNodes, onlyNodes, openNode, opener } from './stage/nodes.ts';

const places = ['香港', '东京', '台北', '洛杉矶', '新加坡'];
const names = Array.from({ length: 20 }, (_, index) => {
  const number = String(Math.floor(index / places.length) + 1).padStart(3, '0');
  return `${places[index % places.length] ?? ''} ${number} 精品专线`;
});

/** The names that are not there in full. */
const cutNames = (page: Page) =>
  page.evaluate<string[]>(`[...document.querySelectorAll('[data-row] bdi')]
    .filter((name) => name.getBoundingClientRect().width > name.parentElement.clientWidth + 1)
    .map((name) => name.textContent)`);

export default flow({
  goal: 'An open node stands beside the list where the list keeps 440 pixels, and covers it elsewhere. Every name can be read.',
  run: async (stage) => {
    const { world, size, picture, named } = stage;
    await onlyNodes(
      world,
      names.map((name, index) => ({ id: index + 1, name, users: index, ...(index % 5 === 2 && { secondsAgo: 3600 }) })),
    );
    named('GB', 'ms', 'K', 'J', 'VLESS', 'example', 'com');
    const { page } = await atTheNodes(stage);
    const list = page.locator('section[aria-label="节点"]');
    const widths = size.isPhone ? [size.width] : [768, 1024, 1251, 1252, 1280, 1366, 1440];
    for (const width of widths) {
      await page.setViewportSize({ width, height: size.height });
      await opener(page, 3).click();
      await expect(openNode(page).getByRole('heading')).toHaveText('台北 001 精品专线');
      const [item, rest] = [await openNode(page).boundingBox(), await list.boundingBox()];
      const isBeside = width >= 1252;
      if (!item || !rest) throw new Error('the node or the list is not there');
      if (isBeside) {
        expect(rest.width, `what is left for the list at ${width}`).toBeGreaterThanOrEqual(440);
        expect(rest.x + rest.width, `where the list ends at ${width}`).toBeLessThanOrEqual(item.x);
      } else expect(item, `the node at ${width}`).toEqual({ x: 0, y: 0, width, height: size.height });
      expect(await cutNames(page), `names that are cut off at ${width}`).toEqual([]);
      if (width === 1024 || width === 1280 || width === 1366) await picture(page, 'nodes-open-many');

      // the next one, and back to the list
      await page.keyboard.press('j');
      await expect(openNode(page).getByRole('heading')).toHaveText('台北 002 精品专线');
      await openNode(page)
        .getByRole('button', { name: isBeside ? '关闭' : '返回', exact: true })
        .click();
      await expect(openNode(page)).toHaveCount(0);
      await expect(opener(page, 8)).toBeFocused();
      expect(await cutNames(page), `names that are cut off at ${width} with nothing open`).toEqual([]);
    }
  },
});
