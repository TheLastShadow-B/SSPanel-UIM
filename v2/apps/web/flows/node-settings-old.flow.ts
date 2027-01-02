import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { atTheNodes, checkIn, later, onlyNodes, openNode, statusRequest } from './stage/nodes.ts';
import { measured, measuredAgain, openAndStay, part, refuse, wholeRequest } from './stage/open-node.ts';

export default flow({
  goal: 'Somebody reads the settings of a node for minutes. Then its details cannot be had any more, and then the whole panel is away: they are told how old the settings are, all the time.',
  run: async (stage) => {
    const { world, size, picture, named } = stage;
    const settings = (host: string) => ({ custom_config: JSON.stringify({ host }) });
    await onlyNodes(world, [
      { id: 1, name: '一号', row: settings('old.example.com') },
      { id: 2, name: '二号' },
    ]);
    await measured(world, 1, []);
    named('GB', 'ms', 'K', 'J', 'IPv', 'old', 'example', 'com');
    const { operator, page } = await atTheNodes(stage);
    /** More than a minute, so the details are asked for once more, and the list too. */
    const pass = (): Promise<void> =>
      later(stage, operator, 65, {
        meanwhile: async () => {
          await checkIn(world, 1, 2);
          await measuredAgain(world, 1);
        },
      });
    const open = openNode(page);
    const list = page.getByRole('group', { name: '状态更新' });
    // over the list there is one place for both
    const words = size.isPhone ? list : page.getByRole('group', { name: '详情更新' });
    await openAndStay(operator, page, 1);
    await part(page, '设置').click();
    await expect(open).toContainText('old.example.com');
    for (let time = 0; time < 3; time++) await pass();
    await expect(words).toHaveText('');

    // somebody changes them, and the page cannot read that
    await world.database.unit().updateTable('node').set(settings('new.example.com')).where('id', '=', '1').execute();
    operator.expect(`500 ${wholeRequest(1)}`);
    await refuse(page, '1', 500);
    for (const minutes of [1, 2]) {
      await pass();
      await expect(words).toHaveText(new RegExp(`^状态没有更新成功，这是\\s*${String(minutes)} 分钟前\\s*的状态。$`));
    }
    await expect(words).toBeInViewport({ ratio: 1 });
    await expect(open).toContainText('old.example.com');
    // another part shows nothing of them
    await part(page, '连通性').click();
    await expect(words).toHaveText('');
    await part(page, '设置').click();
    await expect(words).toHaveText(/^状态没有更新成功/);

    // the list is a minute old now, and these are older: each place says what is so there
    operator.expect(`no answer ${wholeRequest(1)}`, `no answer ${statusRequest}`);
    await operator.hasFiles();
    await operator.hasAnswers();
    await world.server.cut();
    await page.unroute('**/api/v1/admin/nodes/1');
    await later(stage, operator, 65);
    await expect(words).toHaveText(/^连不上服务器，这是\s*3 分钟前\s*的状态。$/);
    if (!size.isPhone) await expect(list).toHaveText(/^连不上服务器，这是\s*1 分钟前\s*的状态。$/);
    await expect(open).toContainText('old.example.com');
    await picture(page, 'node-settings-old');

    await world.server.mend();
    await checkIn(world, 1, 2);
    await later(stage, operator, 15);
    await expect(open).toContainText('new.example.com');
    for (const one of [words, list]) await expect(one).toHaveText('');
  },
});
