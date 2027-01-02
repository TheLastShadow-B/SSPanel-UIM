import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { atTheNodes, later, nowIn, onlyNodes, openNode, row } from './stage/nodes.ts';
import { fullTimeOf, hasNode, measured, troublesNow, troublesOver, troublesSeen } from './stage/open-node.ts';

const day = 86_400;

export default flow({
  goal: 'The day changes while a node is open: what was this evening is now called yesterday, by the clock of the panel and not by that of the browser.',
  run: async (stage) => {
    const { world } = stage;
    // four minutes before midnight where the panel is, which is in the afternoon where the browser is
    world.pass((day - 240 - ((nowIn(world) + 8 * 3600) % day)) * 1000);
    const troubles = (later = 0) =>
      [
        { carrier: 'unicom', state: 'red', from: 30 + later },
        { carrier: 'telecom', state: 'yellow', from: 60 + later, to: 45 + later },
      ] as const;
    await onlyNodes(world, [{ id: 1, name: '香港 01' }]);
    await measured(world, 1, troubles());
    const { operator, page } = await atTheNodes(stage);
    await page.goto('/admin/nodes?open=1');
    await hasNode(operator, 1);
    const wanted = async () => [...(await troublesNow(world, 1)), ...(await troublesOver(world, 1))];
    await expect
      .poll(async () => JSON.stringify(await troublesSeen(page)) === JSON.stringify(await wanted()))
      .toBe(true);
    expect((await troublesSeen(page)).join()).toMatch(
      /^23:\d\d 起，联通中断，已 \d\d 分钟,2[23]:\d\d 至 23:\d\d，电信缓慢，1\d 分钟$/,
    );

    // six minutes: the page asks for the nodes each time, and for the last 24 hours when a minute is over
    for (let minute = 1; minute <= 6; minute++) {
      await later(stage, operator, 60, {
        meanwhile: async () => {
          await world.database
            .unit()
            .updateTable('node')
            .set({ node_heartbeat: nowIn(world) - 5 })
            .execute();
          await measured(world, 1, troubles(minute));
        },
      });
    }
    await expect
      .poll(async () => JSON.stringify(await troublesSeen(page)) === JSON.stringify(await wanted()))
      .toBe(true);
    expect((await troublesSeen(page)).join()).toMatch(
      /^昨天 23:\d\d 起，联通中断，已 \d\d 分钟,昨天 2[23]:\d\d 至 23:\d\d，电信缓慢，1\d 分钟$/,
    );

    // the full time of the last check-in, for a pointer, a finger and the keyboard
    const heard = (await world.database.unit().selectFrom('node').select('node_heartbeat').executeTakeFirstOrThrow())
      .node_heartbeat;
    const time = openNode(page).locator('dd').getByRole('button');
    await expect(time).toHaveText(/^\d+ (秒|分钟)前$/);
    await expect(time).toHaveAttribute('title', fullTimeOf(heard));
    await time.press('Enter');
    await expect(time).toHaveText(fullTimeOf(heard));
    expect(fullTimeOf(heard)).toMatch(/ 00:0\d:\d\d$/);
    await time.press('Enter');
    await expect(time).toHaveText(/前$/);
    await expect(row(page, 1)).toContainText('联通中断');
  },
});
