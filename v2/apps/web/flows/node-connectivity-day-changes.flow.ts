import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { expectDay, groupOf, measuresGroup, type MadeUpTarget } from './stage/node-day.ts';
import { atTheNodes, checkIn, later, nowIn, onlyNodes, openNode } from './stage/nodes.ts';
import { expectTroubles, hasNode, measuredAgain } from './stage/open-node.ts';

const day = 86_400;
const group = 96;
const targets: readonly MadeUpTarget[] = [
  { id: 1031, carrier: 'telecom', label: '北京电信' },
  { id: 1032, carrier: 'unicom', label: '广州联通' },
  { id: 1033, carrier: 'mobile', label: '广州移动' },
];

export default flow({
  goal: 'The day changes while the last 24 hours of a node are open: every time in them is that of the panel, and what was today is now yesterday.',
  run: async (stage) => {
    const { world } = stage;
    // four minutes before midnight where the panel is, which is in the afternoon where the browser is
    world.pass((day - 240 - ((nowIn(world) + 8 * 3600) % day)) * 1000);
    await onlyNodes(world, [{ id: 1, name: '香港 01' }]);
    await groupOf(world, group, targets);
    await measuresGroup(
      world,
      1,
      group,
      targets,
      [
        { carrier: 'unicom', state: 'red', from: 30 },
        { carrier: 'unicom', state: 'yellow', from: 200, to: 180 },
      ],
      { gaps: [{ from: 120, to: 60 }] },
    );
    const { operator, page } = await atTheNodes(stage);
    await page.goto('/admin/nodes?open=1&part=connectivity');
    await hasNode(operator, 1);
    const clock = openNode(page).locator('[data-slot="clock"] > *');
    const times = (): Promise<readonly string[]> =>
      clock.evaluateAll((all) =>
        all.toSorted((a, b) => a.getBoundingClientRect().x - b.getBoundingClientRect().x).map((one) => one.textContent),
      );
    const { gaps, bars } = await expectDay(page, world, 1);
    expect(gaps).toEqual(['22:00 至 23:00，数据不足']);
    expect(bars.find((bar) => bar.startsWith('联通'))).toMatch(/；23:30 起，中断。$/);
    await expectTroubles(page, world, 1);
    expect(await times()).toEqual(['00:00', '06:00', '12:00', '18:00']);

    await later(stage, operator, 300, {
      meanwhile: async () => {
        await checkIn(world, 1);
        await measuredAgain(world, 1);
      },
    });
    const after = await expectDay(page, world, 1);
    expect(after.gaps).toEqual(['昨天 22:00 至 23:00，数据不足']);
    expect(after.bars.find((bar) => bar.startsWith('联通'))).toMatch(/；昨天 23:30 起，中断。$/);
    await expectTroubles(page, world, 1);
    expect(await times()).toEqual(['06:00', '12:00', '18:00', '00:00']);
  },
});
