import { sql } from '@panel/db';
import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { expectDay, groupOf, measuresGroup, type MadeUpTarget } from './stage/node-day.ts';
import { atTheNodes, onlyNodes, openNode, opener } from './stage/nodes.ts';
import { expectTroubles, hasNode, troublesSeen } from './stage/open-node.ts';

const [all, onlyTelecom, none] = [92, 93, 94];
const targets: readonly MadeUpTarget[] = [
  { id: 1011, carrier: 'telecom', label: '北京电信' },
  { id: 1012, carrier: 'unicom', label: '广州联通' },
  { id: 1013, carrier: 'mobile', label: '广州移动' },
];
const telecom: MadeUpTarget = { id: 1014, carrier: 'telecom', label: '上海电信' };

export default flow({
  goal: 'Nothing is known of the last 24 hours of a node, or only a part: the page says why, and never that a line is down.',
  run: async (stage) => {
    const { world } = stage;
    await onlyNodes(world, [
      { id: 1, name: '香港 01' },
      { id: 2, name: '香港 02' },
      { id: 3, name: '香港 03' },
      { id: 4, name: '香港 04' },
      { id: 5, name: '香港 05', isSilent: true },
      { id: 6, name: '香港 06' },
      { id: 7, name: '香港 07', secondsAgo: 47 * 60 },
      { id: 8, name: '香港 08', row: { type: 0 } },
      { id: 9, name: '香港 09', secondsAgo: null, isSilent: true },
    ]);
    await groupOf(world, all, targets);
    await groupOf(world, onlyTelecom, [telecom]);
    await groupOf(world, none, []);
    const unit = world.database.unit();
    const change = (id: number, values: { enabled?: 0; group_id?: number }) =>
      unit.updateTable('tcp_probe').set(values).where('node_id', '=', id).execute();
    await measuresGroup(world, 2, all, targets, [{ carrier: 'unicom', state: 'red', from: 400, to: 310 }], {
      lastRound: 130,
    });
    await change(2, { enabled: 0 });
    await measuresGroup(world, 3, none, [], []);
    await unit.deleteFrom('tcp_probe_round').where('node_id', '=', 3).execute();
    await measuresGroup(world, 4, onlyTelecom, [telecom], []);
    // the targets of two carriers came and went before today
    await sql`UPDATE tcp_probe_round SET states = JSON_REMOVE(states, '$.unicom', '$.mobile') WHERE node_id = 4`.execute(
      unit,
    );
    await measuresGroup(world, 6, all, targets, [], { lastRound: 20 });
    await measuresGroup(world, 7, all, targets, [{ carrier: 'mobile', state: 'yellow', from: 300, to: 240 }], {
      lastRound: 47,
      gaps: [{ from: 200, to: 140 }],
    });
    await measuresGroup(world, 8, all, targets, [{ carrier: 'mobile', state: 'red', from: 90, to: 60 }], {
      lastRound: 60,
    });

    const { operator, page } = await atTheNodes(stage);
    const open = openNode(page);
    const content = open.getByRole('tabpanel');
    const show = async (id: number): Promise<void> => {
      await page.goto(`/admin/nodes?open=${id}&part=connectivity`);
      await expect(open.getByRole('heading')).toHaveText(`香港 0${id}`);
      await hasNode(operator, id);
    };
    /** One sentence, and nothing that looks like a day, a fault or something on its way. */
    const expectOnly = async (sentence: string): Promise<void> => {
      await expect(content).toHaveText(sentence);
      await expect(open.getByRole('img')).toHaveCount(0);
      await expect(open.getByRole('alert')).toHaveCount(0);
    };

    await show(1);
    await expectOnly('这个节点没有开启线路测量。');
    await show(3);
    await expectOnly('这个节点的测量分组里没有目标。');
    await show(5);
    await expectOnly('线路测量已开启，但没有收到结果。');
    await show(9);
    await expectOnly('还没有上报过。');

    // what was measured before it was switched off stays, and it is no fault that nothing came since
    await show(2);
    await expect(content).toContainText(/^这个节点没有开启线路测量。/);
    const off = await expectDay(page, world, 2);
    expect(off.lines).toEqual([
      expect.stringMatching(/未测$/),
      expect.stringMatching(/未测$/),
      expect.stringMatching(/未测$/),
    ]);
    expect(off.gaps).toEqual([expect.stringMatching(/^\d\d:\d\d 起，数据不足$/)]);
    await expectTroubles(page, world, 2);

    // a carrier that is not measured is not one of which nothing is known
    await show(4);
    const some = await expectDay(page, world, 4);
    expect(some.lines).toEqual([expect.stringMatching(/^电信 可用率 100\.00% \d+ ms$/), '联通 未测', '移动 未测']);
    expect([some.bars.length, some.gaps.length]).toEqual([1, 0]);

    // no round for a while: since when stands there once, to the minute
    await show(6);
    expect((await expectDay(page, world, 6)).gaps).toEqual([]);
    await expect
      .poll(() => troublesSeen(page))
      .toEqual([expect.stringMatching(/^\d\d:\d\d 起，暂无测量，已 2[01] 分钟$/)]);
    await show(7);
    const silent = await expectDay(page, world, 7);
    expect(silent.gaps).toEqual([expect.stringMatching(/^\d\d:\d\d 至 \d\d:\d\d，数据不足$/)]);
    await expect
      .poll(() => troublesSeen(page))
      .toEqual([
        expect.stringMatching(/^\d\d:\d\d 起，离线，已 4[78] 分钟$/),
        expect.stringMatching(/^\d\d:\d\d 至 \d\d:\d\d，移动缓慢，60 分钟$/),
      ]);

    await show(8);
    await expect(content).toContainText(/^客户看不到这个节点，它也不会上报。/);
    await expectDay(page, world, 8);
    await expectTroubles(page, world, 8);
    await expect(opener(page, 8)).toBeAttached();
  },
});
