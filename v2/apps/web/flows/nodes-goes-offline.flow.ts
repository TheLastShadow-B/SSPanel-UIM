import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import {
  addNodes,
  atTheNodes,
  checkIn,
  later,
  namesNow,
  onlyNodes,
  openNode,
  opener,
  row,
  statusRequest,
} from './stage/nodes.ts';
import { hold } from './stage/steps.ts';

export default flow({
  goal: 'A node goes offline while somebody points at it: its row says so where it is, and moves when nobody is there.',
  run: async (stage) => {
    const { world, size } = stage;
    await onlyNodes(
      world,
      [1, 2, 3, 4].map((id) => ({ id, name: `节点 ${id}` })),
    );
    const { operator, page } = await atTheNodes(stage);
    const inOrder = ['节点 1', '节点 2', '节点 3', '节点 4'];
    await expect.poll(() => namesNow(page)).toEqual(inOrder);

    /** Somebody is at the third row: with the pointer, and on a phone with the keyboard that is connected to it. */
    const arrive = async (): Promise<void> => {
      if (!size.isPhone) return row(page, 3).hover();
      await page.getByRole('searchbox').focus();
      await page.keyboard.press('Tab');
      await opener(page, 3).focus();
    };
    const leave = async (): Promise<void> => {
      if (size.isPhone) await page.getByRole('searchbox').focus();
      else await page.mouse.move(5, 5);
    };
    // a letter of another shape could still move the rows
    await operator.hasFiles();
    await arrive();
    const box = await row(page, 3).boundingBox();
    // the others check in before the page asks: when all fall silent together, it waits for them instead
    await later(stage, operator, 11 * 60, { meanwhile: () => checkIn(world, 1, 2, 4) });
    await expect(row(page, 3)).toContainText('离线');
    await expect(page.getByRole('button', { name: '离线 1', exact: true })).toBeVisible();
    expect(await namesNow(page)).toEqual(inOrder);
    expect(await row(page, 3).boundingBox()).toEqual(box);

    // a new one comes at the end, and one that is gone keeps its place and says so
    await addNodes(world, [{ id: 5, name: '更坏的节点', secondsAgo: 3600 }]);
    await world.database.unit().deleteFrom('node').where('id', '=', '1').execute();
    await later(stage, operator, 15);
    await expect(row(page, 1)).toContainText('已删除');
    await expect.poll(() => namesNow(page)).toEqual([...inOrder, '更坏的节点']);
    expect(await row(page, 3).boundingBox()).toEqual(box);

    // that somebody leaves moves nothing by itself; the next answer does, which is kept until that was seen
    const question = await hold(page, statusRequest);
    await leave();
    expect(await namesNow(page)).toEqual([...inOrder, '更坏的节点']);
    question.release();
    await later(stage, operator, 15);
    // both of these are offline, so they stand first, by name
    await expect.poll(() => namesNow(page)).toEqual(['更坏的节点', '节点 3', '节点 2', '节点 4']);

    // and so does what somebody chooses, although they are still there
    await arrive();
    await checkIn(world, 2, 3, 4);
    await later(stage, operator, 15);
    await expect(row(page, 3)).toContainText('在线');
    await page.getByRole('searchbox').fill('节点');
    await expect.poll(() => namesNow(page)).toEqual(['更坏的节点', '节点 2', '节点 3', '节点 4']);
    await expect(openNode(page)).toHaveCount(0);
  },
});
