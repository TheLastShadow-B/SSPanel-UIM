import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import {
  addNodes,
  atTheNodes,
  checkIn,
  deleteNode,
  fellSilent,
  later,
  namesNow,
  onlyNodes,
  openNode,
  row,
  statusRequest,
  touch,
} from './stage/nodes.ts';
import { hold } from './stage/steps.ts';

export default flow({
  goal: 'A node goes offline while somebody is at the list: its row says so where it is, and moves when they have done nothing for a minute.',
  run: async (stage) => {
    const { world, size } = stage;
    await onlyNodes(
      world,
      [1, 2, 3, 4].map((id) => ({ id, name: `节点 ${id}` })),
    );
    const { operator, page } = await atTheNodes(stage);
    const inOrder = ['节点 1', '节点 2', '节点 3', '节点 4'];
    await expect.poll(() => namesNow(page)).toEqual(inOrder);
    // a letter of another shape could still move the rows
    await operator.hasFiles();

    /** The pointer comes to the third row and stays there; a finger touches it and is gone again. */
    const arrive = async (): Promise<void> => {
      if (!size.isPhone) return row(page, 3).hover();
      const box = await row(page, 3).boundingBox();
      await touch(page, { x: (box?.x ?? 0) + 60, y: (box?.y ?? 0) + 20 });
    };
    await later(stage, operator, 90, { meanwhile: () => checkIn(world, 1, 2, 3, 4) });
    await arrive();
    const box = await row(page, 3).boundingBox();
    await later(stage, operator, 15, { meanwhile: () => fellSilent(world, 11 * 60, 3) });
    await expect(row(page, 3)).toContainText('离线');
    await expect(page.getByRole('button', { name: '离线 1', exact: true })).toBeVisible();
    expect(await namesNow(page)).toEqual(inOrder);
    expect(await row(page, 3).boundingBox()).toEqual(box);

    // a new one comes at the end, and one that is gone keeps its place and says so
    await addNodes(world, [{ id: 5, name: '更坏的节点', secondsAgo: 3600 }]);
    await deleteNode(world, 1);
    await later(stage, operator, 15);
    await expect(row(page, 1)).toContainText('已删除');
    await expect.poll(() => namesNow(page)).toEqual([...inOrder, '更坏的节点']);
    expect(await row(page, 3).boundingBox()).toEqual(box);

    // A minute after they came, with the pointer still there. That moves nothing by itself; the next answer does, which is
    // kept until that was seen.
    const question = await hold(page, statusRequest);
    await later(stage, operator, 30, { isKept: true });
    await question.asked();
    expect(await namesNow(page)).toEqual([...inOrder, '更坏的节点']);
    question.release();
    // both of these are offline, so they stand first, by name
    await expect.poll(() => namesNow(page)).toEqual(['更坏的节点', '节点 3', '节点 2', '节点 4']);

    // what somebody chooses counts at once, although they are still there
    await page.mouse.move(5, 5);
    await arrive();
    await checkIn(world, 2, 3, 4);
    await later(stage, operator, 15);
    await expect(row(page, 3)).toContainText('正常');
    expect(await namesNow(page)).toEqual(['更坏的节点', '节点 3', '节点 2', '节点 4']);
    await page.getByRole('searchbox').fill('节点');
    await expect.poll(() => namesNow(page)).toEqual(['更坏的节点', '节点 2', '节点 3', '节点 4']);
    await expect(openNode(page)).toHaveCount(0);
  },
});
