import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { accountMenu, expectPage, signIn } from './stage/steps.ts';

export default flow({
  goal: "A customer who opens the operator's app is told so and led to the customers' app.",
  run: async ({ person, account, picture }) => {
    const [someone, own] = [await person(), await account()];
    const page = await someone.open('/admin/nodes');
    await signIn(page, own);
    await expect(page.getByText('这个账户不能打开管理后台。')).toBeVisible();
    await expect(page.getByRole('navigation')).toHaveCount(0);
    await expect(accountMenu(page)).toHaveCount(0);
    await picture(page, 'customer-in-operators-app');
    await page.getByRole('link', { name: '前往用户中心' }).click();
    await expectPage(page, '首页');
    // a customer has no way to the operator's app
    await accountMenu(page).click();
    await expect(page.getByRole('menuitem')).toHaveText(['退出登录']);
  },
});
