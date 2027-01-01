import type { Page } from 'playwright';
import { expect } from './stage/expect.ts';
import { flow, type Stage } from './stage/flow.ts';
import type { Person } from './stage/person.ts';
import { count, expectPage, fillIn, hearAll, hold, signInForm, signInRequest } from './stage/steps.ts';

const refusal = '429 POST /api/v1/session';

/**
 * Takes the three places that the server has for one address, with people who sign in there at the same moment. None of
 * them gets an answer before the line to Redis is released, so the places stay taken for as long as the flow needs.
 * Four try: that one of them is refused, which takes no Redis, is how one knows that the three others are in.
 */
async function takeAllPlaces({ world, account }: Stage, { address }: Person): Promise<() => Promise<number[]>> {
  const accounts = await Promise.all([1, 2, 3, 4].map(() => account()));
  world.redis.hold();
  const tries = accounts.map(async ({ email, password }) => {
    const headers = { 'content-type': 'application/json', origin: world.address, 'x-forwarded-for': address };
    const body = JSON.stringify({ email, password });
    return (await fetch(`${world.address}/api/v1/session`, { method: 'POST', headers, body })).status;
  });
  const answers = Promise.all(tries);
  // when the flow ends early, nobody waits for them any more
  answers.catch(() => undefined);
  expect(await Promise.race(tries)).toBe(429);
  return async () => {
    world.redis.release();
    return (await answers).sort();
  };
}
const all = [200, 200, 200, 429];

/** Presses the button and waits until the server has refused. Says how many seconds it asks to wait. */
async function expectRefusal(page: Page, press: () => Promise<void>): Promise<number> {
  const [answer] = await Promise.all([page.waitForResponse((response) => response.status() === 429), press()]);
  await answer.finished();
  return Number(answer.headers()['retry-after']);
}

export default flow({
  goal: 'The server asks to come back in 2 seconds: the page waits that long and signs in by itself. Whoever changes something and presses again waits as long.',
  run: async (stage) => {
    const own = await stage.account();

    // Somebody who changes a field while it waits is asked for nothing more, and nothing is sent by itself. For this
    // page time passes only when it is told, so the wait is not over before the field is changed.
    const hasty = await stage.person();
    hasty.expect(refusal);
    const { clock } = hasty.browser;
    const now = Date.now() + stage.world.ahead();
    await clock.install({ time: now });
    const changed = await hasty.open('/');
    await fillIn(changed, own);
    await clock.pauseAt(now + 60 * 60 * 1000);
    const form = signInForm(changed);
    const sent = async (): Promise<number> => {
      await hearAll(changed);
      return count(hasty, signInRequest);
    };
    /** Sends the form while all places are taken, lets most of the 2 seconds pass, and takes the last letter away. */
    const waitAndChange = async (before: number): Promise<void> => {
      const letThemIn = await takeAllPlaces(stage, hasty);
      const seconds = await expectRefusal(changed, async () => {
        await form.button.click();
        // what the form itself leaves to a timer
        await clock.runFor(10);
      });
      expect(seconds).toBe(2);
      await clock.runFor(1500);
      expect(await sent()).toBe(before + 1);
      await expect(form.working).toBeVisible();
      await form.email.press('End');
      await form.email.press('Backspace');
      await expect(form.button).toBeVisible();
      expect(await letThemIn()).toEqual(all);
    };
    await waitAndChange(0);
    await clock.runFor(60_000);
    expect(await sent()).toBe(1);

    // Pressing again does not make it sooner: what they typed by then goes out when the time is over
    await fillIn(changed, { ...own, email: `${own.email}x` });
    await waitAndChange(1);
    await form.email.press('Enter');
    await clock.runFor(10);
    await expect(form.working).toBeVisible();
    await clock.runFor(400);
    expect(await sent()).toBe(2);
    await clock.runFor(200);
    expect(await sent()).toBe(3);
    await clock.resume();
    await expectPage(changed, '首页');

    // and somebody who does nothing is signed in, with the time that passes for everybody
    const patient = await stage.person();
    patient.expect(refusal);
    const page = await patient.open('/');
    await fillIn(page, own);
    // the places are free again before the page comes back
    const next = await hold(page, signInRequest, { butFirst: 1 });
    const letOthersIn = await takeAllPlaces(stage, patient);
    expect(await expectRefusal(page, () => signInForm(page).button.click())).toBe(2);
    await expect(signInForm(page).working).toBeVisible();
    await expect(page.getByText(/请稍|分钟/)).toHaveCount(0);
    expect(await letOthersIn()).toEqual(all);
    next.release();
    await expectPage(page, '首页');
    expect(count(patient, signInRequest)).toBe(2);
    // never sooner than the server said
    expect(await page.evaluate(waited)).toBeGreaterThanOrEqual(2000);
  },
});

/** From the refusal to the next request, in milliseconds, as the browser itself has noted it. */
const waited = `(() => {
  const asked = performance.getEntriesByType('resource').filter(({ name }) => name.endsWith('/api/v1/session'));
  const refused = asked.findIndex(({ responseStatus }) => responseStatus === 429);
  return asked[refused + 1].startTime - asked[refused].responseEnd;
})()`;
