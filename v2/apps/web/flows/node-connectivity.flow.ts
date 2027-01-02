import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { expectDay, groupOf, measuresGroup, type MadeUpTarget } from './stage/node-day.ts';
import { atTheNodes, onlyNodes, openNode } from './stage/nodes.ts';
import {
  contentOf,
  expectTroubles,
  factsSeen,
  factsToSee,
  hasNode,
  openAndStay,
  part,
  troublesSeen,
} from './stage/open-node.ts';

const group = 91;
const long = `${'上海电信第二测量点，'.repeat(7)}n${'m'.repeat(9)}`;
const targets: readonly MadeUpTarget[] = [
  { id: 1001, carrier: 'telecom', label: '<img src="x" onerror="document.title=1"> & 北京' },
  { id: 1002, carrier: 'telecom', label: long },
  { id: 1003, carrier: 'unicom', label: '广州联通' },
  { id: 1004, carrier: 'mobile', label: '广州移动' },
];
/** One that comes and goes, and with it more than the overview shows. */
const times = Array.from({ length: 7 }, (_, index) => 100 + index * 90);

export default flow({
  goal: 'The operator looks at the last 24 hours of a node: every time a carrier was down or slow, every time that nobody knows, and which target it is.',
  run: async (stage) => {
    const { world, size, picture, named } = stage;
    await onlyNodes(
      world,
      [1, 2].map((id) => ({ id, name: `香港 0${id}` })),
    );
    await groupOf(world, group, targets);
    const gaps = [{ from: 21 * 60, to: 19 * 60 }];
    await measuresGroup(
      world,
      1,
      group,
      targets,
      [
        { carrier: 'unicom', state: 'red', from: 40 },
        // slow now, with a number
        { carrier: 'mobile', state: 'yellow', from: 12 },
        { carrier: 'telecom', state: 'yellow', from: 75, to: 20 },
        // over midnight where the panel is
        { carrier: 'mobile', state: 'red', from: 11 * 60, to: 9 * 60 },
        ...times.map((from) => ({ carrier: 'telecom' as const, state: 'red' as const, from, to: from - 20 })),
      ],
      { gaps },
    );
    await measuresGroup(world, 2, group, targets, []);
    named('ms', 'K', 'J', '<img src="x" onerror="document.title=1">', 'nmmmmmmmmm');
    const { operator, page } = await atTheNodes(stage);
    const open = openNode(page);

    // the overview has the last five, and leads to all of them: the same sentences, in the same order
    await openAndStay(operator, page, 1);
    await expectTroubles(page, world, 1, { most: 5 });
    const first = await troublesSeen(page);
    const facts = await factsToSee(world);
    await expect.poll(() => factsSeen(page)).toEqual(facts.get('1'));
    expect(facts.get('1')).toContain('移动: 缓慢 400 ms');
    await open.getByRole('button', { name: `查看全部 ${times.length + 2} 次`, exact: true }).click();
    await expect(page).toHaveURL(/\?open=1&part=connectivity$/);
    await expectTroubles(page, world, 1);
    const all = await troublesSeen(page);
    expect(all).toHaveLength(times.length + 4);
    expect(all.slice(0, first.length).map(withoutLength)).toEqual(first.map(withoutLength));

    const { cells, gaps: unknown, targets: measured } = await expectDay(page, world, 1);
    expect(cells.map((one) => one.length)).toEqual([96, 96, 96]);
    expect(new Set(cells.flat())).toEqual(new Set(['ok', 'slow', 'down', 'unknown']));
    expect(unknown).toEqual([expect.stringMatching(/^昨天 \d\d:\d\d 至 \d\d:\d\d，数据不足$/)]);
    expect(measured).toHaveLength(4);
    // plain text, whoever wrote it
    await expect(open.locator('img')).toHaveCount(0);
    expect(long).toHaveLength(80);
    await expect(open.getByText(long, { exact: true })).toBeVisible();
    // each look has a shade of its own, and nothing is red: no node is offline here
    const shades = await open
      .locator('[role="img"] > *')
      .evaluateAll((all) => [
        ...new Set(
          all.map((cell) => `${cell.getBoundingClientRect().height} ${getComputedStyle(cell).backgroundColor}`),
        ),
      ]);
    expect(shades).toHaveLength(4);
    for (const shade of shades) expect(shade).toMatch(/^\d+ rgb\((\d+), \1, \1\)$/);
    await picture(page, 'node-connectivity');

    // one stop for the whole part, and its last line can be reached with the keys
    await part(page, '连通性').focus();
    await page.keyboard.press('Tab');
    await expect(open.getByRole('tabpanel')).toBeFocused();
    expect(await open.getByRole('tabpanel').locator('a, button, input, [tabindex]').count()).toBe(0);
    await page.keyboard.press('End');
    await expect(contentOf(page).getByRole('row').last()).toBeInViewport({ ratio: 1 });
    await expect(open.getByRole('table', { name: '测量目标' })).toBeInViewport({ ratio: 1 });
    await picture(page, 'node-connectivity-targets');
    await page.keyboard.press('Home');
    await expect(contentOf(page).getByRole('img').first()).toBeInViewport({ ratio: 1 });

    // at every width nothing is wider than its place, and a cell is never so narrow that it is lost
    for (const width of [...(size.isPhone ? [320, 360] : [1024, 1280, 1366]), size.width]) {
      await page.setViewportSize({ width, height: size.height });
      await expect
        .poll(() => page.evaluate('document.documentElement.scrollWidth - innerWidth'))
        .toBeLessThanOrEqual(0);
      const cut = contentOf(page)
        .locator(':is(li, th, td, p, span, table)')
        .evaluateAll((all) => all.filter((one) => one.scrollWidth > one.clientWidth + 1 && one.clientWidth > 0))
        .then((found) => found.length);
      expect(await cut, `what is cut off at ${width}`).toBe(0);
      const narrowest = await open
        .locator('[role="img"] > *')
        .evaluateAll((all) => Math.min(...all.map((cell) => cell.getBoundingClientRect().width)));
      // 96 of them beside each other have 272 px on the narrowest phone
      expect(narrowest, `the narrowest cell at ${width}`).toBeGreaterThan(width < 360 ? 2.8 : 3);
    }

    // the next node in the same part, without anything of the one before
    await page.keyboard.press('j');
    await expect(open.getByRole('heading')).toHaveText('香港 02');
    await hasNode(operator, 2);
    await expectDay(page, world, 2);
    expect(await troublesSeen(page)).toEqual([]);
  },
});

/** A minute can have passed between two looks. */
const withoutLength = (sentence: string): string => sentence.replace(/，已 .*$/, '');
