import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { expectPage, expectSignInWindow, signIn, signInForm } from './stage/steps.ts';

export default flow({
  goal: 'A session that was remembered ends early. The window that asks again has the box chosen, and it is remembered again.',
  example: true,
  run: async ({ person, account, world, pass }) => {
    const [someone, own] = [await person(), await account()];
    const page = await someone.open('/example');
    await signInForm(page).remember.click();
    await signIn(page, own);
    await expectPage(page, '留言');
    // the page that finds out is not the one on which the box was chosen
    await page.reload();
    await expectPage(page, '留言');
    await page.getByLabel('新留言').fill('你好');
    await world.database.unit().deleteFrom('session').where('user_id', '=', String(own.id)).execute();
    someone.expect('401 POST /api/v1/example');
    await page.getByRole('button', { name: '保存', exact: true }).click();
    await expectSignInWindow(page);
    const form = signInForm(page);
    await expect(form.remember).toBeChecked();
    await form.password.fill(own.password);
    await form.button.click();
    await expect(page.getByText(`${own.email}：你好`)).toBeVisible();
    await pass(5 * 24 * 60);
    await page.reload();
    await expectPage(page, '留言');
  },
});
