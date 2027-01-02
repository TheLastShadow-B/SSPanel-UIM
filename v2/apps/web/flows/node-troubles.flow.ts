import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { atTheNodes, gigabyte, onlyNodes, openNode } from './stage/nodes.ts';
import { hasNode, measured, troublesNow, troublesOver, troublesSeen } from './stage/open-node.ts';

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
    const goTo = async (id: number): Promise<void> => {
      await page.goto(`/admin/nodes?open=${id}`);
      await hasNode(operator, id);
    };

    await goTo(1);
    await expect
      .poll(() => troublesSeen(page))
      .toEqual([...(await troublesNow(world, 1)), ...(await troublesOver(world, 1))]);
    const [first, second] = await troublesSeen(page);
    expect(first).toMatch(/^\d\d:\d\d 起，联通中断，已 \d\d 分钟$/);
    expect(second).toMatch(/^\d\d:\d\d 起，电信缓慢，已 \d\d 分钟$/);
    // nothing stands above it but the name, the state and the parts
    const top = async (text: string | RegExp): Promise<number> =>
      (await open.getByText(text).first().boundingBox())?.y ?? Number.NaN;
    expect(await top(/联通中断，已/)).toBeLessThan(await top('最后上报'));
    await expect(open.locator('[data-look="down"]')).toHaveCount(0);
    await picture(page, 'node-troubles');

    // silent: since the last check-in, whatever its carriers were before
    await goTo(2);
    await expect
      .poll(() => troublesSeen(page))
      .toEqual([expect.stringMatching(/^\d\d:\d\d 起，离线，已 4[78] 分钟$/), ...(await troublesOver(world, 2))]);
    await expect(open.locator('[data-look="down"]')).toHaveText('离线');
    await picture(page, 'node-offline');

    // one that comes and goes: the last five times, and a way to all of them
    await goTo(3);
    const over = await troublesOver(world, 3);
    expect(over).toHaveLength(times.length);
    await expect.poll(() => troublesSeen(page)).toEqual([...(await troublesNow(world, 3)), ...over.slice(0, 5)]);
    expect((await troublesSeen(page))[0]).toMatch(/^昨天 \d\d:\d\d 之前开始，移动缓慢，超过 23 小时/);
    await picture(page, 'node-unsteady');
    await open.getByRole('button', { name: '查看全部 7 次', exact: true }).click();
    await expect(page).toHaveURL(/\?open=3&part=connectivity$/);

    // no round for a while, and none at all
    await goTo(4);
    await expect
      .poll(() => troublesSeen(page))
      .toEqual([expect.stringMatching(/^\d\d:\d\d 起，暂无测量，已 2[01] 分钟$/)]);
    for (const [id, state, sentence] of [
      [5, '暂无测量', '线路测量已开启，但没有收到结果。'],
      [6, '流量用尽', '已用 500.00 GB，限额 400.00 GB。'],
      [7, '从未上线', '还没有上报过。'],
      [8, '已隐藏', '客户看不到这个节点，它也不会上报。'],
      [9, '在线', '没有问题。'],
    ] as const) {
      await goTo(id);
      await expect(open.locator('[data-slot="state"]')).toHaveText(state);
      await expect(open.getByRole('tabpanel')).toContainText(new RegExp(`^\\s*${sentence}`));
      expect(await troublesSeen(page)).toEqual([]);
    }

    // at every width nothing is wider than its place, and every value can be read
    await goTo(3);
    for (const width of size.isPhone ? [360, size.width] : [1024, 1280, 1366]) {
      await page.setViewportSize({ width, height: size.height });
      await expect
        .poll(() => page.evaluate('document.documentElement.scrollWidth - innerWidth'))
        .toBeLessThanOrEqual(0);
      const cut = open
        .locator('[data-slot="side-panel-content"] :is(li, dt, dd, p, button)')
        .evaluateAll((all) => all.filter((one) => one.scrollWidth > one.clientWidth + 1).map((one) => one.textContent));
      expect(await cut, `what is cut off at ${width}`).toEqual([]);
    }
  },
});
