import type { Page } from 'playwright';
import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { atTheNodes, onlyNodes, openNode, opener } from './stage/nodes.ts';

const places = ['香港', '东京', '台北', '大阪', '首尔'];
/** On a computer as shops write them: 34 letters, and what tells two nodes apart stands at the end. */
const nameOf = (index: number, isPhone: boolean): string => {
  const place = places[index % places.length] ?? '';
  const number = String(Math.floor(index / places.length) + 1).padStart(2, '0');
  return isPhone ? `${place} 精品专线 ${number}` : `${place} IEPL 精品专线 流媒体解锁 倍率 2.5 家宽原生 ${number}`;
};

/** The names that are not there in full, and how much room a name has at least. */
const look = (page: Page) =>
  page.evaluate<{ readonly cut: string[]; readonly room: number }>(`(() => {
    const names = [...document.querySelectorAll('[data-row] bdi')];
    const roomOf = (name) => {
      const cell = name.closest('th');
      const box = cell ?? name.parentElement;
      const { paddingLeft, paddingRight } = getComputedStyle(box);
      return box.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight);
    };
    return {
      cut: names.filter((name) => name.getBoundingClientRect().width > roomOf(name) + 1).map((name) => name.textContent),
      room: Math.min(...names.map(roomOf)),
    };
  })()`);
/** What a table says above its columns. A narrow list has none. */
const columns = async (page: Page): Promise<string> =>
  (await page.getByRole('columnheader').allTextContents()).join(' ');

/** At each width of the window what the list shows, with nothing open and with a node open. */
const widths: Readonly<Record<number, readonly [closed: string, open: string]>> = {
  768: ['名称 状态 人数', ''],
  1024: ['名称 状态 人数', ''],
  1251: ['名称 状态 电信 联通 移动 人数 流量', ''],
  1252: ['名称 状态 电信 联通 移动 人数 流量', ''],
  1280: ['名称 状态 电信 联通 移动 人数 流量', ''],
  1366: ['名称 状态 电信 联通 移动 人数 流量 限额', ''],
  1440: ['名称 状态 电信 联通 移动 人数 流量 限额', '名称 状态 人数'],
  1600: ['名称 状态 电信 联通 移动 人数 流量 限额', '名称 状态 电信 联通 移动 人数'],
};

export default flow({
  goal: 'An open node stands beside the list where the list keeps 440 pixels, and covers it elsewhere. A name has 320 pixels at least on a computer, and can be read.',
  run: async (stage) => {
    const { world, size, picture, named } = stage;
    await onlyNodes(
      world,
      Array.from({ length: 20 }, (_, index) => ({
        id: index + 1,
        name: nameOf(index, size.isPhone),
        users: index,
        ...(index % 5 === 2 && { secondsAgo: 3600 }),
      })),
    );
    named('GB', 'ms', 'IEPL', 'K', 'J', 'VLESS', 'example', 'com');
    const { page } = await atTheNodes(stage);
    const list = page.locator('section[aria-label="节点"]');
    const heading = openNode(page).getByRole('heading');

    /** Every name is there in full, and the columns are those that leave it the room. */
    const expectNames = async (width: number, isOpen: boolean): Promise<void> => {
      const when = `at ${width} with ${isOpen ? 'a node' : 'nothing'} open`;
      const wanted = widths[width]?.[isOpen ? 1 : 0] ?? '';
      // behind a node that covers the list nobody sees it
      if (wanted !== '') await expect.poll(() => columns(page), `the columns ${when}`).toBe(wanted);
      const { cut, room } = await look(page);
      expect(cut, `names that are cut off ${when}`).toEqual([]);
      if (!size.isPhone) expect(room, `what a name has ${when}`).toBeGreaterThanOrEqual(320);
    };
    for (const width of size.isPhone ? [size.width] : Object.keys(widths).map(Number)) {
      await page.setViewportSize({ width, height: size.height });
      await expectNames(width, false);
      await opener(page, 3).click();
      await expect(heading).toHaveText(nameOf(2, size.isPhone));
      const isBeside = width >= 1252;
      const [item, rest] = [await openNode(page).boundingBox(), await list.boundingBox()];
      if (!item || !rest) throw new Error('the node or the list is not there');
      if (isBeside) {
        expect(rest.width, `what is left for the list at ${width}`).toBeGreaterThanOrEqual(440);
        expect(rest.x + rest.width, `where the list ends at ${width}`).toBeLessThanOrEqual(item.x);
        await expectNames(width, true);
      } else expect(item, `the node at ${width}`).toEqual({ x: 0, y: 0, width, height: size.height });
      if ([1024, 1280, 1366, 1440].includes(width)) await picture(page, 'nodes-open-many');

      // the next one, and back to the list
      await page.keyboard.press('j');
      await expect(heading).toHaveText(nameOf(7, size.isPhone));
      await openNode(page)
        .getByRole('button', { name: isBeside ? '关闭' : '返回', exact: true })
        .click();
      await expect(openNode(page)).toHaveCount(0);
      await expect(opener(page, 8)).toBeFocused();
    }
  },
});
