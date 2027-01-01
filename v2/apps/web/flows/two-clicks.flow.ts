import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { count, expectPage, signInForm, signInRequest } from './stage/steps.ts';

export default flow({
  goal: 'Somebody presses "sign in" twice, and Enter as well: one request is sent.',
  run: async ({ person, account, picture }) => {
    const [someone, own] = [await person(), await account()];
    const page = await someone.open('/');
    const form = signInForm(page);
    await form.email.fill(own.email);
    await form.password.fill(own.password);
    // the answer takes as long as the rest of this
    const held = Promise.withResolvers<undefined>();
    await page.route('**/api/v1/session', async (route) => {
      await held.promise;
      await route.continue();
    });
    await form.button.dblclick();
    await expect(form.working).toBeVisible();
    // it says that it is not to be pressed now, and somebody does all the same
    await form.working.click({ force: true });
    await form.password.press('Enter');
    await picture(page, 'working');
    held.resolve(undefined);
    await expectPage(page, '首页');
    expect(count(someone, signInRequest)).toBe(1);
  },
});
