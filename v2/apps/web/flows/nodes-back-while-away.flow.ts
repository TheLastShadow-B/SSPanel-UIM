import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import {
  atTheNodes,
  checkIn,
  fellSilent,
  later,
  lookAway,
  namesNow,
  onlyNodes,
  row,
  statusRequest,
  touch,
} from './stage/nodes.ts';

const ids = [1, 2, 3, 4, 5];
const names = ids.map((id) => `节点 ${id}`);

export default flow({
  goal: 'The operator comes back to the page while the server is away, and works in the list. No row moves under them when it is back.',
  run: async (stage) => {
    const { world, size } = stage;
    await onlyNodes(
      world,
      ids.map((id) => ({ id, name: `节点 ${id}` })),
    );
    const { operator, page } = await atTheNodes(stage);
    await expect.poll(() => namesNow(page)).toEqual(names);
    let place = 100;
    /** The pointer moves a little, or a finger touches the list. */
    const stir = async (): Promise<void> => {
      const box = await row(page, 2).boundingBox();
      const at = { x: (box?.x ?? 0) + place++, y: (box?.y ?? 0) + 20 };
      await (size.isPhone ? touch(page, at) : page.mouse.move(at.x, at.y));
    };

    operator.expect(`no answer ${statusRequest}`);
    await operator.hasFiles();
    await lookAway(page);
    await world.server.cut();
    await later(stage, operator, 120);
    await lookAway(page, false);
    await expect(page.getByRole('group', { name: '状态更新' })).toContainText('连不上服务器');
    for (let time = 0; time < 3; time++) {
      await stir();
      await later(stage, operator, 15);
    }
    await stir();
    await world.server.mend();
    await later(stage, operator, 15, {
      meanwhile: async () => {
        await checkIn(world, ...ids);
        await fellSilent(world, 3600, 5);
      },
    });
    await expect(row(page, 5)).toContainText('离线');
    expect(await namesNow(page)).toEqual(names);

    // a minute without a sign of life, and the next answer
    for (let time = 0; time < 4; time++)
      await later(stage, operator, 15, { meanwhile: () => checkIn(world, 1, 2, 3, 4) });
    await expect.poll(() => namesNow(page)).toEqual(['节点 5', '节点 1', '节点 2', '节点 3', '节点 4']);

    // the answer that comes right after they came back puts the list in order, also when they are at work already
    await stir();
    await operator.hasAnswers();
    await lookAway(page);
    await checkIn(world, 5);
    await fellSilent(world, 3600, 3);
    await lookAway(page, false);
    await stir();
    await expect.poll(() => namesNow(page)).toEqual(['节点 3', '节点 1', '节点 2', '节点 4', '节点 5']);
  },
});
