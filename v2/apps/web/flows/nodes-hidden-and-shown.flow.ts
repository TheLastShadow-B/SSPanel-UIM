import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { atTheNodes, checkIn, later, listRequest, onlyNodes, row, setVisible } from './stage/nodes.ts';
import { count } from './stage/steps.ts';

export default flow({
  goal: 'Somebody else hides a node and shows it again. The list says so with its next answer, without reading everything anew.',
  run: async (stage) => {
    const { world } = stage;
    await onlyNodes(world, [
      { id: 1, name: '一号' },
      { id: 2, name: '二号' },
    ]);
    const { operator, page } = await atTheNodes(stage);
    await expect(row(page, 1)).toContainText('正常');
    const number = (text: string) => page.getByRole('button', { name: text, exact: true });
    const read = count(operator, listRequest);

    await later(stage, operator, 15, { meanwhile: () => setVisible(world, false, 1) });
    await expect(row(page, 1)).toContainText('已隐藏');
    await expect(number('已隐藏 1')).toBeVisible();
    await expect(number('正常 1')).toBeVisible();

    await later(stage, operator, 15, {
      meanwhile: async () => {
        await setVisible(world, true, 1);
        await checkIn(world, 1);
      },
    });
    await expect(row(page, 1)).toContainText('正常');
    await expect(number('正常 2')).toBeVisible();
    expect(count(operator, listRequest)).toBe(read);
  },
});
