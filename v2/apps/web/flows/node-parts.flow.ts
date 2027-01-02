import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { atTheNodes, onlyNodes, openNode, opener } from './stage/nodes.ts';
import { contentOf, measured, openAndStay, part, troublesSeen } from './stage/open-node.ts';

export default flow({
  goal: 'Somebody without a pointer opens a node, goes through its parts, on to the next one and back, and keeps the address of a part.',
  run: async (stage) => {
    const { world, size } = stage;
    await onlyNodes(
      world,
      [1, 2, 3].map((id) => ({ id, name: `香港 0${id}` })),
    );
    // so much was wrong with these two that they are longer than the window
    const times = [60, 100, 140, 180, 220, 260];
    for (const id of [1, 2]) {
      await measured(
        world,
        id,
        times.map((from) => ({ carrier: 'unicom', state: 'red', from, to: from - 20 })),
      );
    }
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
    await expect(open.getByRole('tabpanel', { name: '设置' })).toContainText('没有协议设置。');
    await expect(open.locator('[role="tabpanel"]')).toHaveCount(1);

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

    // another one begins at its top, also in a window so low that what is there at once does not fit
    await page.setViewportSize({ width: size.width, height: 320 });
    const scrolled = (): Promise<number> => contentOf(page).evaluate((content) => content.scrollTop);
    const left = (): Promise<number> =>
      contentOf(page).evaluate(({ scrollHeight, clientHeight, scrollTop }) => scrollHeight - clientHeight - scrollTop);
    await page.keyboard.press('End');
    await expect.poll(left).toBeLessThanOrEqual(1);
    // the page glides, and its last pixel takes a moment
    let before = -1;
    const isStill = async (): Promise<boolean> => {
      const [last, at] = [before, await scrolled()];
      before = at;
      return at === last;
    };
    await expect.poll(isStill, { intervals: [100] }).toBe(true);
    expect(before).toBeGreaterThan(0);
    await page.keyboard.press('k');
    await expect(name).toHaveText('香港 01');
    await expect.poll(async () => (await troublesSeen(page)).length).toBe(5);
    await expect.poll(scrolled).toBe(0);
    await page.setViewportSize({ width: size.width, height: size.height });
    await page.keyboard.press('j');
    await expect(name).toHaveText('香港 02');
    await expect.poll(async () => (await troublesSeen(page)).length).toBe(5);

    // and has the keyboard also when what had it is not there any more
    await open.getByRole('button', { name: '查看全部 6 次' }).focus();
    await page.keyboard.press('j');
    await expect(name).toHaveText('香港 03');
    await expect(open).toBeFocused();
    await page.keyboard.press('k');
    await expect(name).toHaveText('香港 02');
    // "back" closes it, with everything that was looked at
    await page.goBack();
    await expect(open).toHaveCount(0);
    await expect(page).toHaveURL(/\/admin\/nodes$/);
  },
});
