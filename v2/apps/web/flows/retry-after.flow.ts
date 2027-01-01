import type { Response } from 'playwright';
import { expect } from './stage/expect.ts';
import { flow, type Account, type Stage } from './stage/flow.ts';
import type { Person } from './stage/person.ts';
import { expectPage, signIn, signInForm } from './stage/steps.ts';

/** Three people behind the same address sign in with passwords that take long to check, so the next one has to wait. */
function crowd(accounts: readonly Account[], { world }: Stage, { address }: Person): Promise<number>[] {
  return accounts.map(async ({ email, password }) => {
    const headers = { 'content-type': 'application/json', origin: world.address, 'x-forwarded-for': address };
    const body = JSON.stringify({ email, password });
    return (await fetch(`${world.address}/api/v1/session`, { method: 'POST', headers, body })).status;
  });
}

export default flow({
  goal: 'The server asks to come back in 2 seconds: the page waits that long and signs in by itself, unless something is changed.',
  run: async (stage) => {
    const { person, account } = stage;
    const [someone, own] = [await person(), await account()];
    const slow = await Promise.all([1, 2, 3].map(() => account({ slow: true })));
    someone.expect('429 POST /api/v1/session');
    const page = await someone.open('/');
    const form = signInForm(page);
    const refused: { readonly at: number; readonly seconds: number }[] = [];
    const sent: number[] = [];
    page.on('request', (request) => {
      if (request.method() === 'POST') sent.push(performance.now());
    });
    page.on('response', (response: Response) => {
      if (response.status() !== 429) return;
      refused.push({ at: performance.now(), seconds: Number(response.headers()['retry-after']) });
    });

    // somebody who changes a field while it waits is asked for nothing more, and nothing is sent
    const before = crowd(slow, stage, someone);
    await signIn(page, own);
    await expect.poll(() => refused.length).toBe(1);
    expect(refused[0]?.seconds).toBe(2);
    await expect(form.working).toBeVisible();
    await form.email.press('End');
    await form.email.press('Backspace');
    await expect(form.button).toBeVisible();
    expect(await Promise.all(before)).toEqual([200, 200, 200]);
    await page.waitForTimeout(2500);
    expect(sent.length).toBe(1);

    const others = crowd(slow, stage, someone);
    await signIn(page, own);
    await expect.poll(() => refused.length).toBe(2);
    await expect(form.working).toBeVisible();
    await expect(page.getByText(/请稍|分钟/)).toHaveCount(0);
    await expectPage(page, '首页');
    expect(await Promise.all(others)).toEqual([200, 200, 200]);
    // never sooner than the server said
    for (const [index, { at, seconds }] of refused.entries()) {
      const next = sent.find((time) => time > at);
      expect((next ?? 0) - at, `the wait after refusal ${index + 1}`).toBeGreaterThanOrEqual(seconds * 1000 - 20);
    }
    expect(sent.length).toBeLessThanOrEqual(1 + 3);
  },
});
