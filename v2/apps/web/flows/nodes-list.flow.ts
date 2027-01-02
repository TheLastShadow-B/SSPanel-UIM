import { readFileSync } from 'node:fs';
import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { atTheNodes, expectAllNodes, later, nodesToSee, openNode, opener, usualNodes } from './stage/nodes.ts';

/** Texts that stand in the secrets of the made-up data and nowhere else. */
const canaries = (): readonly string[] => {
  const file = new URL('../../../tools/dataset/src/canaries.json', import.meta.url);
  return [...readFileSync(file, 'utf8').matchAll(/"text": "([^"]+)"/g)].flatMap(([, text]) => text ?? []);
};

export default flow({
  goal: 'An operator sees every node of the panel once, as it is in the database, and the browser never gets a secret.',
  run: async (stage) => {
    const { world, size } = stage;
    await usualNodes(world);
    const answers: Promise<string>[] = [];
    const { operator, page } = await atTheNodes(stage);
    page.on('response', (response) => {
      if (response.url().includes('/api/')) answers.push(response.text());
    });
    await expectAllNodes(page, stage);
    const wanted = await nodesToSee(world, size);
    expect(wanted.length).toBeGreaterThan(100);
    // one of each kind that the data has: whoever changes the data sees here what is not shown any more
    for (const state of ['在线', '从未上线', '已隐藏']) expect(wanted.map((node) => node.state)).toContain(state);

    // markup in a name is text
    const marked = wanted.find(({ name }) => name.includes('<b>'));
    await opener(page, Number(wanted[0]?.id)).click();
    await expect(openNode(page).getByRole('heading')).toHaveText(wanted[0]?.name ?? '');
    await page.goBack();
    await expect(openNode(page)).toHaveCount(0);
    await page.getByRole('searchbox').fill('<b>');
    await opener(page, Number(marked?.id)).click();
    await expect(openNode(page).getByRole('heading')).toHaveText(marked?.name ?? '');

    // every answer that came so far, and the ones to both questions of the page
    await Promise.all([
      page.waitForResponse((response) => response.url().endsWith('/nodes/status')),
      later(stage, operator, 15),
    ]);
    // what an answer said cannot be read any more once the page is left
    await Promise.all(answers);
    await page.reload();
    await expect(opener(page, Number(marked?.id))).toBeAttached();
    const texts = await Promise.all(answers);
    expect(texts.filter((text) => text.includes('"last_check_in"')).length).toBeGreaterThan(1);
    expect(canaries().length).toBeGreaterThan(10);
    expect(canaries().filter((canary) => texts.some((text) => text.includes(canary)))).toEqual([]);
  },
});
