import { canaries } from './stage/canaries.ts';
import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { atTheNodes, nodesSeen, openNode, usualNodes } from './stage/nodes.ts';
import { factsSeen, factsToSee } from './stage/open-node.ts';

/** What is searched for, and how many of the made-up nodes that finds at least. All of these are gone through. */
const some = [
  // fixed ones, and hours that are used, make no sense, or cannot be read
  ['rate', 20],
  ['level', 5],
  ['address', 2],
  ['bandwidth', 2],
] as const;
/** VMess with a country, a limit of speed and a wrong day for its traffic, hidden, the largest numbers, an unknown kind, no address. */
const others = [5, 51, 63, 69, 66] as const;

export default flow({
  goal: 'An operator goes through the nodes with the keyboard and reads what each is used for, for whom it is and what it costs them, as it is in the database.',
  run: async (stage) => {
    const { world } = stage;
    await usualNodes(world);
    // a day that no month has
    await world.database
      .unit()
      .updateTable('node')
      .set({ bandwidthlimit_resetday: 40 })
      .where('id', '=', String(others[0]))
      .execute();
    const { operator, page } = await atTheNodes(stage);
    const answers: Promise<string>[] = [];
    page.on('response', (response) => {
      if (response.url().includes('/api/')) answers.push(response.text().catch(() => ''));
    });
    const wanted = await factsToSee(world);
    const openId = (): string => new URL(page.url()).searchParams.get('open') ?? '';
    const expectFacts = async (id: string): Promise<void> => {
      // there are many of them, and an answer takes some milliseconds
      const look = { message: `the values of node ${id}`, intervals: [20, 20, 50, 100] };
      await expect.poll(() => factsSeen(page), look).toEqual(wanted.get(id));
    };

    for (const [word, least] of some) {
      await page.goto(`/admin/nodes?q=${word}`);
      const first = page.locator('[data-row]').first().locator('[data-control="open"]');
      await expect(first).toBeVisible();
      const ids = (await nodesSeen(page)).map(({ id }) => id);
      expect(ids.length, word).toBeGreaterThanOrEqual(least);
      await first.click();
      await expect(openNode(page)).toBeFocused();
      for (const [place, id] of ids.entries()) {
        if (place > 0) await page.keyboard.press('j');
        // the browser tells its address a moment after the key
        await expect.poll(openId, { message: `number ${place + 1} of "${word}"`, intervals: [10, 20, 50] }).toBe(id);
        await expectFacts(id);
      }
      // at the last one nothing happens
      await page.keyboard.press('j');
      await expectFacts(ids.at(-1) ?? '');
      expect(await page.evaluate('new URLSearchParams(location.search).get("open")')).toBe(ids.at(-1));
    }
    for (const id of others) {
      await page.goto(`/admin/nodes?open=${id}`);
      await expectFacts(String(id));
    }

    await operator.hasAnswers();
    const texts = await Promise.all(answers);
    expect(texts.filter((text) => text.includes('"config_problem"')).length).toBeGreaterThan(30);
    expect(canaries().filter((canary) => texts.some((text) => text.includes(canary)))).toEqual([]);
  },
});
