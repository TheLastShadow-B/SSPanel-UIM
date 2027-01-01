import type { Page } from 'playwright';
import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { atTheNodes, onlyNodes, openNode, opener, row } from './stage/nodes.ts';

/** Where the window is, and which row stands at the top of it. */
const place = (page: Page) =>
  page.evaluate<string>(`(() => {
    const first = [...document.querySelectorAll('[data-row]')].find((one) => one.getBoundingClientRect().top >= 0);
    return Math.round(scrollY) + ' ' + first?.dataset.row + ' at ' + Math.round(first?.getBoundingClientRect().top);
  })()`);

export default flow({
  goal: 'An operator opens a node far down in the list, goes on to the next one and closes it, and the list is where it was.',
  run: async (stage) => {
    const { world, size } = stage;
    const nodes = Array.from({ length: 200 }, (_, index) => ({ id: index + 1, name: `节点 ${index + 1}` }));
    await onlyNodes(world, [...nodes, { id: 300, name: '坏节点', secondsAgo: 3600 }]);
    const { operator, page } = await atTheNodes(stage);
    await expect(opener(page, 1)).toBeVisible();
    // a letter of another shape could still move the rows
    await operator.hasFiles();
    await page.evaluate('scrollTo(0, 4000)');
    await expect.poll(() => page.evaluate('scrollY')).toBe(4000);
    await expect(opener(page, 76)).toBeInViewport({ ratio: 1 });
    const before = await place(page);

    // "back" closes it, and so does the button; each time the list is at the same place
    for (const isButton of [false, true]) {
      await opener(page, 76).click();
      const open = openNode(page);
      await expect(open.getByRole('heading')).toHaveText('节点 76');
      await expect(page).toHaveURL(/\/admin\/nodes\?open=76$/);
      await expect(row(page, 76)).toHaveAttribute('data-current', 'true');
      await expect(open).toContainText('没有问题。');
      if (!size.isPhone) {
        // the arrows come up when the pointer is there
        await open.hover();
        await open.getByRole('button', { name: '下一个（J）' }).click();
        await expect(open.getByRole('heading')).toHaveText('节点 77');
        await open.getByRole('button', { name: '上一个（K）' }).click();
      } else {
        // the keyboard goes from the list to the node, which takes a moment
        await expect(open).toBeFocused();
        await page.keyboard.press('j');
        await expect(open.getByRole('heading')).toHaveText('节点 77');
        await page.keyboard.press('k');
      }
      await expect(open.getByRole('heading')).toHaveText('节点 76');
      if (isButton) await open.getByRole('button', { name: size.isPhone ? '返回' : '关闭', exact: true }).click();
      else await page.goBack();
      await expect(open).toHaveCount(0);
      await expect(page).toHaveURL(/\/admin\/nodes$/);
      await expect.poll(() => place(page)).toBe(before);
    }

    // the address of a node: it is open at once, and closing it leads to the list and not out of the panel
    await page.goto('/admin/nodes?open=300');
    await expect(openNode(page).getByRole('heading')).toHaveText('坏节点');
    await expect(openNode(page)).toContainText(/最后上报\s*1 小时前/);
    await openNode(page).getByRole('button', { name: '1 小时前' }).click();
    await expect(openNode(page).getByRole('button', { name: /^2026-03-01 08:\d\d:\d\d$/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(openNode(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/admin\/nodes$/);
    await expect(opener(page, 300)).toBeVisible();

    // one that never was
    for (const nobody of ['999', 'abc', '1,2']) {
      await page.goto(`/admin/nodes?open=${nobody}`);
      await expect(openNode(page)).toContainText('没有这个节点。');
      await expect(opener(page, 1)).toBeAttached();
    }
  },
});
