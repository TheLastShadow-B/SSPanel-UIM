import type { Page } from 'playwright';
import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { atTheNodes, namesNow, onlyNodes, opener, openNode, toolsButton } from './stage/nodes.ts';

/** A menu has the keyboard a moment after it was pressed for, and draws that in the next picture. */
const nextPicture = (page: Page) =>
  page.evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(null))))');

/** Presses a key until this has the keyboard, as somebody does who cannot use a pointer. */
async function goTo(page: Page, wanted: ReturnType<Page['locator']>, key = 'Tab'): Promise<void> {
  for (let press = 0; press < 30; press++) {
    await page.keyboard.press(key);
    await nextPicture(page);
    if (await wanted.evaluateAll((all) => all.some((one) => one === one.ownerDocument.activeElement))) return;
  }
  throw new Error(`${key} does not lead to ${String(wanted)}`);
}

export default flow({
  goal: 'An operator does everything at the list of nodes with the keyboard alone.',
  run: async (stage) => {
    const nodes = Array.from({ length: 40 }, (_, index) => ({
      id: index + 1,
      name: `节点 ${index + 1}`,
      users: 40 - index,
    }));
    await onlyNodes(stage.world, [...nodes, { id: 41, name: '坏节点', secondsAgo: 3600 }]);
    const { page } = await atTheNodes(stage);
    const keys = page.keyboard;
    const shows = (...names: readonly string[]) =>
      expect.poll(async () => (await namesNow(page)).slice(0, names.length)).toEqual(names);
    /** The search from anywhere. */
    const search = async (): Promise<void> => {
      await keys.press('/');
      await expect(page.getByRole('searchbox')).toBeFocused();
    };
    const menu = page.getByRole('menu');
    await shows('坏节点', '节点 1');

    // a number above the list, and back
    await goTo(page, page.getByRole('button', { name: '离线 1', exact: true }));
    await keys.press('Enter');
    await expect.poll(() => namesNow(page)).toEqual(['坏节点']);
    await keys.press('Space');
    await shows('坏节点', '节点 1');

    // the search from anywhere, and a filter after it
    await search();
    await keys.type('3');
    await shows('节点 3', '节点 13', '节点 23');
    if (stage.size.isPhone) {
      await goTo(page, toolsButton(page));
      await keys.press('Enter');
    }
    await goTo(page, page.getByRole('button', { name: '状态 筛选', exact: true }));
    await keys.press('Enter');
    await expect(page.getByRole('menuitemcheckbox', { name: '有问题', exact: true })).toBeFocused();
    await keys.press('Enter');
    await expect(page.getByText('没有符合条件的内容。')).toBeVisible();
    await keys.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^状态.*筛选$/ })).toBeFocused();
    await goTo(page, page.getByRole('button', { name: '清除筛选', exact: true }));
    await keys.press('Enter');
    await shows('坏节点', '节点 1');

    // the order: the header of a column, or on a phone the menu that stands for it
    await search();
    if (stage.size.isPhone) {
      await goTo(page, page.getByRole('button', { name: '排序', exact: true }));
      await keys.press('Enter');
      await expect(menu.and(page.locator(':focus-within'))).toBeVisible();
      await goTo(page, page.getByRole('menuitemradio', { name: '人数，从高到低', exact: true }), 'ArrowDown');
      await keys.press('Enter');
      // it stays open for another choice
      await expect(page).toHaveURL(/sort=-users$/);
      await keys.press('Escape');
      await expect(menu).toHaveCount(0);
      await expect(page.getByRole('button', { name: /^排序/ })).toBeFocused();
    } else {
      await goTo(page, page.getByRole('button', { name: '人数', exact: true }));
      await keys.press('Enter');
      await expect(page).toHaveURL(/sort=users$/);
      await keys.press('Enter');
    }
    await expect(page).toHaveURL(/sort=-users$/);
    await shows('节点 1', '节点 2');

    // the list is one stop, and the arrows lead through it
    await search();
    await goTo(page, opener(page, 1));
    await keys.press('ArrowDown');
    await expect(opener(page, 2)).toBeFocused();
    await keys.press('End');
    await expect(opener(page, 41)).toBeFocused();
    await keys.press('Home');
    await expect(opener(page, 1)).toBeFocused();
    await keys.press('ArrowDown');
    await expect(opener(page, 2)).toBeFocused();

    // open, on to the next ones, back to the one before, and closed
    await keys.press('Enter');
    const name = openNode(page).getByRole('heading');
    await expect(name).toHaveText('节点 2');
    await expect(openNode(page)).toBeFocused();
    for (const [key, next] of [
      ['j', '节点 3'],
      ['j', '节点 4'],
      ['k', '节点 3'],
      ['k', '节点 2'],
      ['k', '节点 1'],
      // it is the first one
      ['k', '节点 1'],
      ['j', '节点 2'],
    ] as const) {
      await keys.press(key);
      await expect(name).toHaveText(next);
    }
    await expect(page).toHaveURL(/open=2$/);
    await keys.press('Escape');
    await expect(openNode(page)).toHaveCount(0);
    await expect(opener(page, 2)).toBeFocused();
    await expect(page).toHaveURL(/sort=-users$/);
  },
});
