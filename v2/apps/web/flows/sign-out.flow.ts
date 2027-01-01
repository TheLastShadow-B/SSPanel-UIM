import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import {
  accountMenu,
  count,
  expectInMemory,
  expectPage,
  expectSignInScreen,
  fillIn,
  hold,
  signOut,
} from './stage/steps.ts';

const request = 'DELETE /api/v1/session';

export default flow({
  goal: 'Signing out ends in the sign-in screen with nothing of the account in memory. When it fails, it says so and changes nothing.',
  example: true,
  run: async ({ person, account, world, picture }) => {
    const [someone, own] = [await person(), await account()];
    const { email, name, password } = own;
    const page = await someone.open('/example');
    await fillIn(page, own);
    await page.keyboard.press('Enter');
    await expectPage(page, '留言');
    // Nobody has touched anything since, and the field had the keyboard when it went: the password is gone all the same.
    // The search is a real one, because it finds who is signed in
    await expectInMemory(page, { email, password }, ['email']);

    await page.getByLabel('新留言').fill('不给别人看的话');
    await page.getByRole('button', { name: '保存', exact: true }).click();
    await expect(page.getByText(`${email}：不给别人看的话`)).toBeVisible();
    await expectInMemory(page, { email, note: '不给别人看的话', password }, ['email', 'note']);

    // what comes after the page is there too
    await someone.hasFiles('account-menu', 'sign-in-window');
    await world.server.cut();
    someone.expect(`no answer ${request}`);
    await signOut(page);
    // it stands in the menu, below what was pressed, and the page is as it was
    const item = page.getByRole('menuitem', { name: '退出登录', exact: true });
    const message = item.getByText('没有退出登录：');
    await expect(message).toBeVisible();
    await expect(item).toContainText('没有退出登录：连不上服务器，请检查网络。');
    await expect(page.getByText(`${email}：不给别人看的话`)).toBeVisible();
    await picture(page, 'sign-out-failed');
    await world.server.mend();

    // the next try begins where the message is, and the message goes with it
    const again = await hold(page, request);
    await item.click();
    await again.asked;
    await expect(page.getByRole('menuitem', { name: '正在退出', exact: true })).toBeVisible();
    await expect(message).toHaveCount(0);
    again.release();
    await expectSignInScreen(page);
    await expect(accountMenu(page)).toHaveCount(0);
    expect(count(someone, request)).toBe(2);
    await expectInMemory(page, { email, name, note: '不给别人看的话' }, []);
    expect(new URL(page.url()).pathname).toBe('/');
    expect((await someone.browser.cookies()).map((cookie) => cookie.name)).toEqual(['known']);
  },
});
