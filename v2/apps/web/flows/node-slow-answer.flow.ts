import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { atTheNodes, onlyNodes, openNode, opener } from './stage/nodes.ts';
import { dayRequest, factsSeen, factsToSee, measured, troublesSeen, wholeRequest } from './stage/open-node.ts';
import { hearAll, hold } from './stage/steps.ts';

export default flow({
  goal: 'The answer about a node is slow, and the operator goes on to the next one. What comes late is never shown there.',
  run: async (stage) => {
    const { world } = stage;
    await onlyNodes(world, [
      { id: 1, name: '香港 01', row: { server: 'one.example.com', node_class: 1 } },
      { id: 2, name: '香港 02', row: { server: 'two.example.com', node_class: 2 } },
    ]);
    await measured(world, 1, [{ carrier: 'unicom', state: 'red', from: 200, to: 100 }]);
    await measured(world, 2, [{ carrier: 'mobile', state: 'yellow', from: 90, to: 60 }]);
    const { operator, page } = await atTheNodes(stage);
    const [whole, day] = [await hold(page, wholeRequest(1)), await hold(page, dayRequest(1))];
    await opener(page, 1).click();
    await whole.asked();
    await day.asked();
    // what the list knows is there at once, and it can be seen that more is on its way
    await expect(openNode(page)).toContainText(/最后上报.*人数\s*0 人/s);
    await expect(openNode(page).getByText('加载中…')).toHaveCount(2);

    // everything that is ever shown from now on
    await page.evaluate(`(() => {
      globalThis.shown = [];
      const write = () => shown.push(document.querySelector('[data-slot="side-panel"]')?.innerText ?? '');
      new MutationObserver(write).observe(document.body, { childList: true, characterData: true, subtree: true });
    })()`);
    await page.keyboard.press('j');
    await expect(openNode(page).getByRole('heading')).toHaveText('香港 02');
    const wanted = await factsToSee(world);
    await expect.poll(() => factsSeen(page)).toEqual(wanted.get('2'));
    await expect.poll(() => troublesSeen(page)).toEqual([expect.stringContaining('移动缓慢')]);
    whole.release();
    day.release();
    await hearAll(page);
    await operator.hasAnswers();
    expect(await factsSeen(page)).toEqual(wanted.get('2'));
    expect(await troublesSeen(page)).toEqual([expect.stringContaining('移动缓慢')]);
    const shown = await page.evaluate<string[]>('shown');
    expect(shown.length).toBeGreaterThan(0);
    const mixed = shown.filter((text) => text.includes('香港 02') && /one\.example\.com|联通中断/.test(text));
    expect(mixed).toEqual([]);

    // and it is right when somebody goes back to it
    await page.keyboard.press('k');
    await expect.poll(() => factsSeen(page)).toEqual(wanted.get('1'));
    await expect.poll(() => troublesSeen(page)).toEqual([expect.stringContaining('联通中断')]);

    // what was known of the other one is forgotten, and not shown until there is an answer again
    await operator.hasAnswers();
    const later = [await hold(page, wholeRequest(2)), await hold(page, dayRequest(2))];
    await page.keyboard.press('j');
    await expect(openNode(page).getByRole('heading')).toHaveText('香港 02');
    for (const one of later) await one.asked();
    await expect(openNode(page).getByText('加载中…')).toHaveCount(2);
    await expect(openNode(page)).not.toContainText(/two\.example\.com|移动缓慢/);
    for (const one of later) one.release();
    await expect.poll(() => factsSeen(page)).toEqual(wanted.get('2'));
  },
});
