import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import {
  addNodes,
  atTheNodes,
  deleteNode,
  later,
  listRequest,
  namesNow,
  onlyNodes,
  openNode,
  opener,
} from './stage/nodes.ts';
import { openAndStay } from './stage/open-node.ts';
import { count, hearAll, listen } from './stage/steps.ts';

export default flow({
  goal: 'A node is deleted while it is open: its place says so and the list stays. A new one appears by itself.',
  run: async (stage) => {
    const { world, picture, named } = stage;
    await onlyNodes(
      world,
      [1, 2, 3].map((id) => ({ id, name: `节点 ${id}` })),
    );
    named('GB', 'ms', 'K', 'J');
    const { operator, page } = await atTheNodes(stage);
    await openAndStay(operator, page, 2);
    const open = openNode(page);
    await expect(open).toContainText('没有问题。');

    const said = await listen(page);
    await deleteNode(world, 2);
    await later(stage, operator, 15);
    await expect(open).toContainText('这个节点已被删除。');
    await expect(open.getByRole('heading')).toHaveText('节点 2');
    await expect(opener(page, 1)).toBeAttached();
    await picture(page, 'nodes-deleted');
    // who does not see that hears it, and only once
    await later(stage, operator, 15);
    await later(stage, operator, 15);
    expect((await said()).filter((text) => text.includes('删除'))).toEqual(['节点 2 已被删除。']);
    // on to the next one from there
    await open.focus();
    await page.keyboard.press('j');
    await expect(open.getByRole('heading')).toHaveText('节点 3');
    await page.goBack();
    await expect(open).toHaveCount(0);
    // a minute after the last key its row goes too
    await later(stage, operator, 60);
    await expect.poll(() => namesNow(page)).toEqual(['节点 1', '节点 3']);

    await hearAll(page);
    const asked = count(operator, listRequest);
    await addNodes(world, [{ id: 4, name: '节点 4' }]);
    await later(stage, operator, 15);
    await expect.poll(() => namesNow(page)).toEqual(['节点 1', '节点 3', '节点 4']);
    // and the list is not read each time
    await later(stage, operator, 15);
    await later(stage, operator, 15);
    await hearAll(page);
    expect(count(operator, listRequest)).toBe(asked + 1);
  },
});
