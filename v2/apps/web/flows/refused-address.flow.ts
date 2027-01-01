import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { expectPage, fillIn, signIn, signInForm } from './stage/steps.ts';

export default flow({
  goal: 'The server does not take an email address that is too long: the page says so in words of its own, next to the field.',
  run: async ({ person, account, picture }) => {
    const [someone, own] = [await person(), await account()];
    someone.expect('422 POST /api/v1/session');
    const page = await someone.open('/');
    const form = signInForm(page);
    await fillIn(page, { email: `${'a'.repeat(300)}@example.com`, password: own.password });
    const [answer] = await Promise.all([page.waitForResponse((one) => one.status() === 422), form.button.click()]);
    await expect(form.email).toHaveAccessibleDescription('邮箱太长了，请检查一下。');
    await expect(form.email).toBeFocused();
    await expect(form.password).toHaveValue(own.password);
    // what the server wrote is for whoever reads its answers, and has words of no language
    const [, message] = /"message":"([^"]+)"/.exec(await answer.text()) ?? [];
    expect(message).toContain('255');
    expect(await page.evaluate('document.body.innerText')).not.toContain(message);
    await picture(page, 'refused-address');
    await signIn(page, own);
    await expectPage(page, '首页');
  },
});
