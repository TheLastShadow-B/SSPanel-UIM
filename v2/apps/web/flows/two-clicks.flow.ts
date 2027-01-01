import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { count, expectPage, fillIn, hold, signInForm, signInRequest } from './stage/steps.ts';

export default flow({
  goal: 'Somebody presses "sign in" twice, and Enter as well: one request is sent.',
  run: async ({ person, account, picture }) => {
    const [someone, own] = [await person(), await account()];
    const page = await someone.open('/');
    const form = signInForm(page);
    await fillIn(page, own);
    // the answer takes as long as the rest of this
    const sent = await hold(page, signInRequest);
    await form.button.dblclick();
    await sent.asked();
    await expect(form.working).toBeVisible();
    // it says that it is not to be pressed now, and somebody does all the same
    await form.working.click({ force: true });
    await form.password.press('Enter');
    await picture(page, 'working');
    sent.release();
    await expectPage(page, '首页');
    expect(count(someone, signInRequest)).toBe(1);
  },
});
