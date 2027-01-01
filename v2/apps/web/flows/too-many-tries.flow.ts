import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { count, expectPage, expectToTypeAnew, hearAll, signIn, signInForm, signInRequest } from './stage/steps.ts';

export default flow({
  goal: 'After five wrong passwords somebody is told how many minutes to wait, and signs in when they are over.',
  run: async ({ person, account, password, picture, pass, world }) => {
    const [someone, own] = [await person(), await account()];
    someone.expect('401 POST /api/v1/session', '429 POST /api/v1/session');
    const page = await someone.open('/');
    const form = signInForm(page);
    const now = (): number => (Date.now() + world.ahead()) / 60_000;
    const begin = now();
    /** Goes to so many minutes after the first try, however long it has taken to get here. */
    const goTo = (minutes: number): Promise<void> => pass(begin + minutes - now());
    for (let tries = 1; tries <= 5; tries++) {
      const wrong = password();
      await signIn(page, { email: own.email, password: wrong });
      await expect(page.getByText('邮箱或密码不正确。请重新输入。')).toBeVisible();
      await expectToTypeAnew(page, wrong);
    }
    // Each counts for 15 minutes, and a part of a minute is said as a whole one. In the middle of a minute there are 30
    // seconds until it is another number
    await goTo(4.5);
    await signIn(page, own);
    await expect(page.getByText('尝试次数太多，请在 11 分钟后再试。')).toBeVisible();
    await expect(form.email).toHaveValue(own.email);
    await expect(form.password).toHaveValue(own.password);
    // so long a wait is not sat through in the background
    await expect(form.button).toBeVisible();
    await picture(page, 'too-many-tries');
    expect(count(someone, signInRequest)).toBe(6);
    // the answer is known, so asking again does not reach the server, which would hold it against them
    await form.button.click();
    await expect(page.getByText('尝试次数太多，请在 11 分钟后再试。')).toBeVisible();

    // the last minute is a minute too
    await goTo(14.5);
    await form.button.click();
    await expect(page.getByText('尝试次数太多，请在 1 分钟后再试。')).toBeVisible();
    await hearAll(page);
    expect(count(someone, signInRequest)).toBe(6);
    await goTo(15.5);
    await form.button.click();
    await expectPage(page, '首页');
  },
});
