import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import {
  atTheNodes,
  down,
  expectAllNodes,
  gigabyte,
  namesNow,
  ok,
  onlyNodes,
  openNode,
  opener,
  row,
  slow,
  toolsButton,
  type MadeUp,
} from './stage/nodes.ts';

const fine = [ok(41), ok(52.4), ok(63)] as const;
/** A carrier that was asked for, and of which the last round says nothing. */
const unmeasured = { state: 'gray', latency: null } as const;

/** One of each kind. Their names stand in the opposite order, so that an order by name alone is seen. */
const nodes: readonly MadeUp[] = [
  { id: 1, name: '节点十一', secondsAgo: 3600 },
  { id: 2, name: '节点 10', secondsAgo: 240, users: 1 },
  { id: 3, name: '节点 9', row: { node_bandwidth: 500n * gigabyte, node_bandwidth_limit: 500n * gigabyte } },
  { id: 4, name: '节点 8', lines: [ok(40), down, unmeasured], users: 12 },
  { id: 5, name: '节点 7', lines: [down, down, ok(70)], users: 3 },
  { id: 6, name: '节点 6', lines: [slow(412.2), ok(66), ok(71)], users: 7 },
  { id: 7, name: '节点 5', isSilent: true, users: 2 },
  {
    id: 8,
    name: '节点 4',
    lines: fine,
    users: 110,
    row: { node_bandwidth: 1500n * gigabyte, node_bandwidth_limit: 4096n * gigabyte },
  },
  { id: 9, name: '节点 3', secondsAgo: null },
  { id: 10, name: '节点 2', secondsAgo: 86_400, row: { type: 0 } },
  // hidden for a minute, so it still looks alive, and its carriers are down
  { id: 11, name: '节点 1', lines: [down, down, down], row: { type: 0 } },
  // it measures, and the last round says that nothing was measured
  { id: 12, name: '节点 0', lines: [unmeasured, ok(20), ok(30)] },
];

export default flow({
  goal: 'An operator sees at once which nodes need somebody, the worst first, and each number above the list shows those nodes.',
  run: async (stage) => {
    const { world, size, picture, named } = stage;
    await onlyNodes(world, nodes);
    named('GB', 'TB', 'ms');
    const { page } = await atTheNodes(stage);
    await expectAllNodes(page, stage);
    const inOrder = ['节点十一', '节点 3', '节点 10', '节点 9', '节点 7', '节点 8', '节点 6', '节点 5'];
    // one that is hidden stands below all others, whatever is wrong with it
    await expect.poll(() => namesNow(page)).toEqual([...inOrder, '节点 0', '节点 4', '节点 1', '节点 2']);
    await picture(page, 'nodes');

    // red is for what is offline and for nothing else
    const red = page.locator('[data-row] [data-slot="state"][data-look="down"]');
    await expect(red).toHaveText(['离线']);
    await expect(row(page, 1).locator('[data-look="down"]')).toHaveCount(1);

    const counts = page.getByRole('list', { name: '节点概况' });
    await expect(counts.getByRole('listitem')).toHaveText(['在线 7', '有问题 8', '离线 1', '已隐藏 2']);
    // the filters come up when a pointer is near, but one that is in use is seen wherever it is
    const filter = (name: string) => page.getByRole('button', { name: new RegExp(`^${name}.*筛选$`) });
    if (!size.isPhone) await expect(filter('状态')).toHaveCSS('opacity', '0');
    for (const [count, parameter, names] of [
      ['有问题 8', 'state=problem', inOrder],
      ['离线 1', 'state=offline', ['节点十一']],
      ['已隐藏 2', 'visible=false', ['节点 1', '节点 2']],
      ['在线 7', 'state=online', [...inOrder.slice(3), '节点 0', '节点 4']],
    ] as const) {
      const button = counts.getByRole('button', { name: count, exact: true });
      await button.click();
      await expect.poll(() => namesNow(page), count).toEqual(names);
      await expect(page).toHaveURL(new RegExp(`/admin/nodes\\?${parameter}$`));
      await expect(button).toHaveAttribute('aria-pressed', 'true');
      if (size.isPhone) await expect(toolsButton(page)).toHaveText('筛选和排序1 项');
      else await expect(filter(parameter.startsWith('state') ? '状态' : '可见')).toHaveCSS('opacity', '1');
      await expect(page.getByText(`另有 ${nodes.length - names.length} 项被筛选隐藏。`)).toBeVisible();
    }
    await counts.getByRole('button', { name: '在线 7', exact: true }).click();
    await expect.poll(async () => (await namesNow(page)).length).toBe(nodes.length);
    await expect(page).toHaveURL(/\/admin\/nodes$/);

    // a phone has no room for the carriers in the list: there they are read in the open node
    await opener(page, 4).click();
    await expect(openNode(page)).toContainText(/电信\s*40 ms\s*联通\s*中断\s*移动\s*无数据/);
  },
});
