import type { Page } from 'playwright';
import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { atTheNodes, checkIn, later, lookAway, onlyNodes, row, statusRequest } from './stage/nodes.ts';
import { hold } from './stage/steps.ts';

/**
 * A question about the nodes, in milliseconds by the clock of the page. That clock goes on while a slow machine is busy,
 * so how many questions there are by now depends on the machine, and how long it is from one to the next does not.
 */
interface Question {
  readonly asked: number;
  /** Null while there is no answer. */
  readonly answered: number | null;
  readonly isRefused: boolean;
}

/** The page writes them down: the one for the list with which it begins, and each for the state after it. */
const writeDown = `(() => {
    const usual = fetch;
    globalThis.questions = [];
    globalThis.fetch = async (...given) => {
      if (!String(given[0]).endsWith(questions.length === 0 ? '/admin/nodes' : '/nodes/status')) return usual(...given);
      const question = { asked: Date.now(), answered: null, isRefused: false };
      questions.push(question);
      const response = await usual(...given);
      question.answered = Date.now();
      question.isRefused = !response.ok;
      return response;
    };
  })()`;
const questions = (page: Page) => page.evaluate<readonly Question[]>('questions');

export default flow({
  goal: 'The list asks 15 seconds after each answer and never twice at a time, not while nobody sees it, and at once when somebody is back.',
  run: async (stage) => {
    const { world } = stage;
    await onlyNodes(world, [
      { id: 1, name: '一号' },
      { id: 2, name: '二号' },
    ]);
    const { operator, page } = await atTheNodes(stage, { isRemembered: true });
    await operator.browser.addInitScript(writeDown);
    await page.reload();
    await expect(row(page, 1)).toContainText('正常');
    const answer = () => page.waitForResponse((response) => response.url().endsWith('/nodes/status'));
    /** The next answer, when so much time has passed in steps of five seconds. */
    const answerAfter = (seconds: number) =>
      Promise.all([
        answer(),
        (async () => {
          for (let time = 0; time < seconds; time += 5) await later(stage, operator, 5);
        })(),
      ]);
    await answerAfter(15);
    await answerAfter(15);

    // a slow answer: nothing else is asked meanwhile, and the next question comes 15 seconds after it
    const slow = await hold(page, statusRequest);
    await later(stage, operator, 15, { isKept: true });
    await slow.asked();
    for (let time = 0; time < 4; time++) await later(stage, operator, 20, { isKept: true });
    expect((await questions(page)).filter(({ answered }) => answered === null)).toHaveLength(1);
    const late = answer();
    slow.release();
    await late;
    await answerAfter(15);

    // an hour in which nobody sees the page, with every timer that goes off in it
    await lookAway(page);
    await operator.hasAnswers();
    const before = (await questions(page)).length;
    world.pass(3600_000);
    await operator.browser.clock.runFor(3600_000);
    expect(await questions(page)).toHaveLength(before);
    await checkIn(world, 1);
    // it has asked before anything else happens
    await lookAway(page, false);
    expect((await questions(page)).length).toBeGreaterThan(before);
    await expect(row(page, 1)).toContainText('正常');
    await expect(row(page, 2)).toContainText('离线');
    await answerAfter(15);

    // the server asks for a moment: that is no fault, and it gets the time that it wants
    operator.expect(`503 ${statusRequest}`);
    await page.route('**/nodes/status', (route) =>
      route.fulfill({
        status: 503,
        headers: { 'retry-after': '40' },
        contentType: 'application/problem+json',
        body: JSON.stringify({
          type: 'about:blank',
          title: 'busy',
          status: 503,
          code: 'unavailable',
          request_id: null,
        }),
      }),
    );
    await answerAfter(15);
    await later(stage, operator, 20);
    // who comes back does not change that
    await lookAway(page);
    await lookAway(page, false);
    const words = page.getByRole('group', { name: '状态更新' });
    await expect(words).toHaveText('');
    await expect(row(page, 1)).toContainText('正常');
    await answerAfter(20);
    // after a minute it is said all the same
    await later(stage, operator, 20);
    await expect(words).toContainText(/^服务器正忙，这是\s*1 分钟前\s*的状态。$/);
    await page.unroute('**/nodes/status');
    await checkIn(world, 1, 2);
    await answerAfter(40);
    await expect(words).toHaveText('');
    await expect(row(page, 2)).toContainText('正常');

    // never before its time, but for the one that somebody caused who came back
    const all = await questions(page);
    const tooSoon = all.filter(({ asked }, index) => {
      const last = all[index - 1];
      if (!last || index === before) return false;
      return last.answered === null || asked - last.answered < (last.isRefused ? 40_000 : 15_000);
    });
    expect(tooSoon).toEqual([]);
    expect(all.length).toBeGreaterThan(8);
  },
});
