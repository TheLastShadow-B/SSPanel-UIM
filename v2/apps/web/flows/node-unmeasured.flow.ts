import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { expectDay, groupOf, measuresGroup, type MadeUpTarget } from './stage/node-day.ts';
import { atTheNodes, onlyNodes, openNode } from './stage/nodes.ts';
import { contentOf, expectTroubles, hasNode, openAndStay, part, troublesSeen } from './stage/open-node.ts';

const [usual, odd] = [101, 102];
const targets: readonly MadeUpTarget[] = [
  { id: 1051, carrier: 'telecom', label: '北京电信' },
  { id: 1052, carrier: 'unicom', label: '广州联通' },
  { id: 1053, carrier: 'mobile', label: '广州移动' },
];
/** Labels that look the same, one that looks like nothing, and one target that is new. */
const oddTargets: readonly MadeUpTarget[] = [
  { id: 1061, carrier: 'telecom', label: '同名' },
  { id: 1062, carrier: 'telecom', label: '同名\u200b' },
  { id: 1063, carrier: 'unicom', label: '\u200b' },
  { id: 1064, carrier: 'mobile', label: '广州移动' },
  { id: 1065, carrier: 'unicom', label: '上海联通', since: 20 },
];

export default flow({
  goal: 'A node measured only a part of the day: nobody is told an end that nobody measured, a few lost rounds hide none, and a share says how much of the day it is about.',
  run: async (stage) => {
    const { world, size, picture, named } = stage;
    await onlyNodes(world, [
      { id: 1, name: '香港 01', secondsAgo: 47 * 60 },
      { id: 2, name: '香港 02' },
      { id: 3, name: '香港 03' },
      { id: 4, name: '香港 04', row: { type: 0 } },
    ]);
    await groupOf(world, usual, targets);
    await groupOf(world, odd, oddTargets);
    await measuresGroup(
      world,
      1,
      usual,
      targets,
      [
        // down when it fell silent
        { carrier: 'mobile', state: 'red', from: 90 },
        // slow, and down in one round, when it stopped measuring for an hour
        { carrier: 'telecom', state: 'yellow', from: 330, to: 250 },
        { carrier: 'unicom', state: 'red', from: 305, to: 300 },
        // the same again right after it
        { carrier: 'telecom', state: 'yellow', from: 240, to: 220 },
        // one round was lost in the middle of it, and the first two after it
        { carrier: 'unicom', state: 'red', from: 200, to: 170 },
        { carrier: 'telecom', state: 'yellow', from: 160, to: 140 },
        // over midnight where the panel is, and then silent
        { carrier: 'unicom', state: 'yellow', from: 10 * 60, to: 9 * 60 },
      ],
      {
        lastRound: 47,
        gaps: [
          { from: 300, to: 240 },
          { from: 185, to: 180 },
          { from: 140, to: 130 },
          { from: 9 * 60 + 20, to: 8 * 60 },
        ],
      },
    );
    // its first hour
    await measuresGroup(
      world,
      2,
      odd,
      oddTargets,
      [
        { carrier: 'telecom', state: 'red', from: 40, to: 30 },
        { carrier: 'mobile', state: 'yellow', from: 12 },
      ],
      { gaps: [{ from: 25 * 60, to: 60 }] },
    );
    await measuresGroup(world, 3, usual, targets, [{ carrier: 'unicom', state: 'red', from: 0 }]);
    await measuresGroup(world, 4, usual, targets, [{ carrier: 'unicom', state: 'red', from: 50 }]);
    named('ms', 'K', 'J');
    const { operator, page } = await atTheNodes(stage);
    const open = openNode(page);

    const silence = { first: /^\d\d:\d\d 起，离线，已 4[78] 分钟$/ };
    await openAndStay(operator, page, 1);
    await expectTroubles(page, world, 1, { ...silence, most: 5 });
    await part(page, '连通性').click();
    await expectDay(page, world, 1);
    await expectTroubles(page, world, 1, silence);
    expect(await troublesSeen(page)).toEqual([
      expect.stringMatching(silence.first),
      expect.stringMatching(/^\d\d:\d\d 起，移动中断，\d\d:\d\d 后没有测量$/),
      expect.stringMatching(/^\d\d:\d\d 至 \d\d:\d\d，电信缓慢，30 分钟$/),
      expect.stringMatching(/^\d\d:\d\d 至 \d\d:\d\d，联通中断，30 分钟$/),
      expect.stringMatching(/^\d\d:\d\d 至 \d\d:\d\d，电信缓慢，\d+ 分钟$/),
      expect.stringMatching(/^\d\d:\d\d 起，联通中断，之后没有测量$/),
      expect.stringMatching(/^\d\d:\d\d 起，电信缓慢，\d\d:\d\d 后没有测量$/),
      expect.stringMatching(/^昨天 23:\d\d 起，联通缓慢，今天 00:\d\d 后没有测量$/),
    ]);
    await picture(page, 'node-unmeasured');

    await page.keyboard.press('j');
    await expect(open.getByRole('heading')).toHaveText('香港 03');
    await hasNode(operator, 3);
    await expectDay(page, world, 3);
    await expectTroubles(page, world, 3);

    await page.keyboard.press('j');
    await expect(open.getByRole('heading')).toHaveText('香港 02');
    await hasNode(operator, 2);
    const first = await expectDay(page, world, 2);
    expect(first.lines).toEqual([
      expect.stringMatching(/^电信 可用率 \d\d\.\d\d%，只测了 4% 的时间 \d+ ms$/),
      expect.stringMatching(/^联通 可用率 100\.00%，只测了 4% 的时间 \d+ ms$/),
      '移动 可用率 100.00%，只测了 4% 的时间 缓慢 400 ms',
    ]);
    expect(first.targets.filter((target) => target.includes('只测了'))).toEqual([
      expect.stringMatching(/^联通 \| 上海联通 \| 100\.00% 只测了 1% \| \d+ ms$/),
    ]);
    expect(first.targets.filter((target) => target.includes('192.0.2.200:'))).toHaveLength(3);
    for (const width of [...(size.isPhone ? [320, 360] : [1024]), size.width]) {
      await page.setViewportSize({ width, height: size.height });
      await expect
        .poll(() => page.evaluate('document.documentElement.scrollWidth - innerWidth'))
        .toBeLessThanOrEqual(0);
      const cut = contentOf(page)
        .locator(':is(li, li > div, th, td, span, table)')
        .evaluateAll((all) => all.filter((one) => one.scrollWidth > one.clientWidth + 1 && one.clientWidth > 0))
        .then((found) => found.length);
      expect(await cut, `what is cut off at ${width}`).toBe(0);
      if (width === 320) await picture(page, 'node-first-hour');
    }
    await contentOf(page).getByRole('row').last().scrollIntoViewIfNeeded();
    await picture(page, 'node-first-hour');

    // customers do not see it, so nothing is said of how it is reached now
    await page.keyboard.press('j');
    await expect(open.getByRole('heading')).toHaveText('香港 04');
    await hasNode(operator, 4);
    const hidden = await expectDay(page, world, 4);
    expect(hidden.targets[0]).toMatch(/^电信 \| 北京电信 \| 100\.00%$/);
    await expect(open.getByRole('columnheader')).toHaveText(['线路', '目标', '可用率']);
    await expectTroubles(page, world, 4);
  },
});
