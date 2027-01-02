import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { atTheNodes, gigabyte, onlyNodes, openNode, opener } from './stage/nodes.ts';
import { expectTroubles, hasNode, measured, part, troublesOver, troublesSeen } from './stage/open-node.ts';

const times = Array.from({ length: 7 }, (_, index) => 60 + index * 40);

export default flow({
  goal: 'Something is wrong with a node. What it is stands first, with since when, and then what was wrong in the last 24 hours.',
  run: async (stage) => {
    const { world, size, picture, named } = stage;
    const full = { node_bandwidth: 500n * gigabyte, node_bandwidth_limit: 400n * gigabyte };
    await onlyNodes(world, [
      { id: 1, name: '香港 01', users: 12 },
      { id: 2, name: '香港 02', secondsAgo: 47 * 60 },
      { id: 3, name: '香港 03' },
      { id: 4, name: '香港 04' },
      { id: 5, name: '香港 05', isSilent: true },
      { id: 6, name: '香港 06', row: full },
      { id: 7, name: '香港 07', secondsAgo: null },
      { id: 8, name: '香港 08', row: { type: 0 } },
      { id: 9, name: '香港 09' },
    ]);
    await measured(world, 1, [
      { carrier: 'unicom', state: 'red', from: 90 },
      { carrier: 'telecom', state: 'yellow', from: 30 },
      { carrier: 'mobile', state: 'yellow', from: 200, to: 185 },
      // over midnight where the panel is
      { carrier: 'telecom', state: 'red', from: 10 * 60, to: 9 * 60 },
    ]);
    await measured(world, 2, [{ carrier: 'unicom', state: 'red', from: 400, to: 310 }], { lastRound: 47 });
    await measured(world, 3, [
      { carrier: 'mobile', state: 'yellow', from: 25 * 60 },
      ...times.map((from) => ({ carrier: 'telecom' as const, state: 'red' as const, from, to: from - 20 })),
    ]);
    await measured(world, 4, [], { lastRound: 20 });
    await measured(world, 9, []);
    named('GB', 'ms', 'K', 'J', 'VLESS', 'example', 'com');
    const { operator, page } = await atTheNodes(stage);
    const open = openNode(page);
    /** The next one in the order of the list, where the worst stands first. */
    const goOnTo = async (id: number): Promise<void> => {
      await page.keyboard.press('j');
      await expect(open.getByRole('heading')).toHaveText(`香港 0${id}`);
      await hasNode(operator, id);
    };
    const expectSentence = async (state: string, sentence: string): Promise<void> => {
      await expect(open.locator('[data-slot="state"]')).toHaveText(state);
      await expect(open.getByRole('tabpanel')).toContainText(new RegExp(`^\\s*${sentence}`));
      expect(await troublesSeen(page)).toEqual([]);
    };

    // silent: since the last check-in, whatever its carriers were before
    await opener(page, 2).click();
    await hasNode(operator, 2);
    await expect
      .poll(() => troublesSeen(page))
      .toEqual([expect.stringMatching(/^\d\d:\d\d 起，离线，已 4[78] 分钟$/), ...(await troublesOver(world, 2))]);
    await expect(open.locator('[data-look="down"]')).toHaveText('离线');

    await goOnTo(7);
    await expectSentence('从未上线', '还没有上报过。');
    await goOnTo(6);
    await expectSentence('流量用尽', '已用 500.00 GB，限额 400.00 GB。');

    // two carriers at once: the one that is down stands first, whatever began later
    await goOnTo(1);
    await expectTroubles(page, world, 1);
    const [first, second] = await troublesSeen(page);
    expect(first).toMatch(/^\d\d:\d\d 起，联通中断，已 \d\d 分钟$/);
    expect(second).toMatch(/^\d\d:\d\d 起，电信缓慢，已 \d\d 分钟$/);
    // nothing stands above it but the name, the state and the parts
    const top = async (text: string | RegExp): Promise<number> =>
      (await open.getByText(text).first().boundingBox())?.y ?? Number.NaN;
    expect(await top(/联通中断，已/)).toBeLessThan(await top('最后上报'));
    await expect(open.locator('[data-look="down"]')).toHaveCount(0);
    await picture(page, 'node-troubles');

    // one that comes and goes: the last five times, and a way to all of them
    await goOnTo(3);
    await expectTroubles(page, world, 3, 5);
    expect((await troublesSeen(page))[0]).toMatch(/^昨天 \d\d:\d\d 之前开始，移动缓慢，超过 23 小时/);
    // at every width nothing is wider than its place, and every value can be read
    for (const width of [...(size.isPhone ? [360] : [1024, 1280, 1366]), size.width]) {
      await page.setViewportSize({ width, height: size.height });
      await expect
        .poll(() => page.evaluate('document.documentElement.scrollWidth - innerWidth'))
        .toBeLessThanOrEqual(0);
      const cut = open
        .locator('[data-slot="side-panel-content"] :is(li, dt, dd, p, button)')
        .evaluateAll((all) => all.filter((one) => one.scrollWidth > one.clientWidth + 1).map((one) => one.textContent));
      expect(await cut, `what is cut off at ${width}`).toEqual([]);
    }
    await open.getByRole('button', { name: `查看全部 ${times.length} 次`, exact: true }).click();
    await expect(page).toHaveURL(/\?open=3&part=connectivity$/);
    await part(page, '概览').click();

    // no round for a while, and none at all
    await goOnTo(4);
    await expect
      .poll(() => troublesSeen(page))
      .toEqual([expect.stringMatching(/^\d\d:\d\d 起，暂无测量，已 2[01] 分钟$/)]);
    await goOnTo(5);
    await expectSentence('暂无测量', '线路测量已开启，但没有收到结果。');

    await goOnTo(9);
    await expectSentence('在线', '没有问题。');
    await goOnTo(8);
    await expectSentence('已隐藏', '客户看不到这个节点，它也不会上报。');
  },
});
