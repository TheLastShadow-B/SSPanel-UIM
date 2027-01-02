import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { atTheNodes, onlyNodes, openNode, opener } from './stage/nodes.ts';
import { contentOf, measured, openAndStay, part, troublesSeen } from './stage/open-node.ts';

export default flow({
  goal: 'Somebody without a pointer opens a node, goes through its parts, on to the next one and back, and keeps the address of a part.',
  run: async (stage) => {
    const { world, picture, named } = stage;
    await onlyNodes(
      world,
      [1, 2, 3].map((id) => ({ id, name: `香港 0${id}` })),
    );
    await measured(
      world,
      2,
      [0, 1, 2, 3, 4, 5].map((index) => ({
        carrier: 'unicom',
        state: 'red',
        from: 60 + index * 40,
        to: 40 + index * 40,
      })),
    );
    named('GB', 'ms', 'K', 'J');
    const { operator, page } = await atTheNodes(stage);
    const open = openNode(page);
    const name = open.getByRole('heading');
    await opener(page, 1).focus();
    await page.keyboard.press('Enter');
    await expect(open).toBeFocused();
    await expect(name).toHaveText('香港 01');
    await expect(page).toHaveURL(/\/admin\/nodes\?open=1$/);

    // the parts are one stop, and the arrows lead from one to the next
    while (!(await part(page, '概览').evaluate((tab) => tab === document.activeElement)))
      await page.keyboard.press('Tab');
    await page.keyboard.press('ArrowRight');
    await expect(part(page, '设置')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(part(page, '设置')).toHaveAttribute('aria-selected', 'true');
    await expect(page).toHaveURL(/\/admin\/nodes\?open=1&part=settings$/);
    await expect(open.getByRole('tabpanel', { name: '设置' })).toHaveText('这个部分正在制作中。');
    await expect(open.locator('[role="tabpanel"]')).toHaveCount(1);
    await picture(page, 'node-part');

    // the next one shows the same part, and the keyboard is still where it was
    await page.keyboard.press('j');
    await expect(name).toHaveText('香港 02');
    await expect(page).toHaveURL(/\/admin\/nodes\?open=2&part=settings$/);
    await expect(part(page, '设置')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/admin\/nodes\?open=2&part=connectivity$/);
    await page.keyboard.press('k');
    await expect(name).toHaveText('香港 01');
    await expect(part(page, '连通性')).toHaveAttribute('aria-selected', 'true');

    // the address is that of this part, for somebody else too
    const bookmark = page.url();
    await page.goto('/admin');
    await page.goto(bookmark);
    await expect(name).toHaveText('香港 01');
    await expect(part(page, '连通性')).toHaveAttribute('aria-selected', 'true');
    // a part that is not there is the first one
    await page.goto('/admin/nodes?open=1&part=prices');
    await expect(part(page, '概览')).toHaveAttribute('aria-selected', 'true');

    // closing leads to the list whatever part was open, and the next node begins with the first
    await part(page, '设置').click();
    await expect(page).toHaveURL(/part=settings$/);
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/\/admin\/nodes$/);
    await openAndStay(operator, page, 2);
    await expect(page).toHaveURL(/\/admin\/nodes\?open=2$/);

    // read from top to bottom: everything that can be pressed is a stop, and from there the rest comes into sight
    await expect(open).toBeFocused();
    await expect.poll(async () => (await troublesSeen(page)).length).toBe(5);
    const stops: string[] = [];
    const now = () => page.evaluate<string>('document.activeElement.innerText');
    while (!stops.at(-1)?.endsWith('前')) {
      expect(stops.length, stops.join(', ')).toBeLessThan(12);
      await page.keyboard.press('Tab');
      stops.push((await now()).trim());
    }
    // the part itself is one too, so that it can be scrolled also where nothing in it can be pressed
    expect(stops.slice(-4)).toEqual([
      '概览',
      expect.stringMatching(/^没有问题。.*地址/s),
      '查看全部 6 次',
      expect.stringMatching(/^\d+ (秒|分钟)前$/),
    ]);
    await page.keyboard.press('End');
    await expect(contentOf(page).locator('dl > div').last()).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Home');
    await expect(contentOf(page).getByRole('listitem').first()).toBeInViewport({ ratio: 1 });

    // the next one begins at its top, and has the keyboard also when what had it is not there any more
    await page.keyboard.press('Shift+Tab');
    await expect(open.getByRole('button', { name: '查看全部 6 次' })).toBeFocused();
    await page.keyboard.press('End');
    await page.keyboard.press('j');
    await expect(name).toHaveText('香港 03');
    await expect.poll(() => contentOf(page).evaluate((content) => content.scrollTop)).toBe(0);
    await expect(open).toBeFocused();
    await page.keyboard.press('k');
    await expect(name).toHaveText('香港 02');
    // "back" closes it, with everything that was looked at
    await page.goBack();
    await expect(open).toHaveCount(0);
    await expect(page).toHaveURL(/\/admin\/nodes$/);
  },
});
