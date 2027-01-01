import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { accountMenu, expectPage, expectSignInScreen, signIn } from './stage/steps.ts';

export default flow({
  goal: 'An operator opens "/admin/nodes", signs in and is there, and goes to the customers\' app and back.',
  run: async ({ person, account, picture, named }) => {
    // what people call themselves is text, also when it looks like a part of the page
    const markup = '<img src="/x" onerror="alert(1)"><b>店长</b> &amp;';
    const [someone, own] = [await person(), await account({ operator: true, name: markup })];
    const page = await someone.open('/admin/nodes');
    await expectSignInScreen(page);
    await expect(page).toHaveTitle('登录 · Example Panel');
    await signIn(page, own);
    await expectPage(page, '节点');
    expect(new URL(page.url()).pathname).toBe('/admin/nodes');

    // the list of nodes is behind the menu
    named('GB', 'TB', 'ms');
    await accountMenu(page).click();
    const menu = page.getByRole('menu');
    await expect(menu).toContainText(own.name);
    await expect(menu).toContainText(own.email);
    await picture(page, 'account-menu');
    await menu.getByRole('menuitem', { name: '用户中心' }).click();
    await expectPage(page, '首页');
    expect(new URL(page.url()).pathname).toBe('/');
    await accountMenu(page).click();
    await menu.getByRole('menuitem', { name: '管理后台' }).click();
    await expectPage(page, '今天');
    expect(new URL(page.url()).pathname).toBe('/admin/');
  },
});
