import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { count, expectPage, hearAll, signIn, signInForm, signInRequest } from './stage/steps.ts';

export default flow({
  goal: 'After five wrong passwords somebody is told how many minutes to wait, and signs in when they are over.',
  run: async ({ person, account, password, picture, pass }) => {
    const [someone, own] = [await person(), await account()];
    someone.expect('401 POST /api/v1/session', '429 POST /api/v1/session');
    const page = await someone.open('/');
    const form = signInForm(page);
    for (let tries = 1; tries <= 5; tries++) {
      await signIn(page, { email: own.email, password: password() });
      await expect(page.getByText('邮箱或密码不正确。请重新输入。')).toBeVisible();
    }
    await pass(4);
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

    // The last minute is a minute too. 54 seconds are left of it, more than this flow may take
    await pass(10.1);
    await form.button.click();
    await expect(page.getByText('尝试次数太多，请在 1 分钟后再试。')).toBeVisible();
    await hearAll(page);
    expect(count(someone, signInRequest)).toBe(6);
    await pass(0.9);
    await form.button.click();
    await expectPage(page, '首页');
  },
});
