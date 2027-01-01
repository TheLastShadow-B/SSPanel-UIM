import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { accountMenu, expectPage, expectSignInScreen, memoryOf, signIn, signOut } from './stage/steps.ts';

export default flow({
  goal: 'Signing out ends in the sign-in screen with nothing of the account in memory. When it fails, it says so and changes nothing.',
  example: true,
  run: async ({ person, account, world, picture }) => {
    const [someone, own] = [await person(), await account()];
    const page = await someone.open('/example');
    await signIn(page, own);
    await expectPage(page, '留言');
    await page.getByLabel('新留言').fill('不给别人看的话');
    await page.getByRole('button', { name: '保存', exact: true }).click();
    await expect(page.getByText(`${own.email}：不给别人看的话`)).toBeVisible();
    // the search is a real one: while somebody is signed in, it finds them. Their password is gone already
    const before = await memoryOf(page);
    expect([before(own.email), before('不给别人看的话')]).toEqual([true, true]);
    expect(before(own.password)).toBe(false);

    await world.server.cut();
    someone.expect('no answer DELETE /api/v1/session');
    await signOut(page);
    await expect(page.getByText('没有退出登录')).toBeVisible();
    await expectPage(page, '留言');
    await expect(page.getByText(`${own.email}：不给别人看的话`)).toBeVisible();
    await picture(page, 'sign-out-failed');
    await world.server.mend();
    await expect(accountMenu(page)).toBeEnabled();

    await signOut(page);
    await expectSignInScreen(page);
    const after = await memoryOf(page);
    expect([own.email, own.name, '不给别人看的话'].filter(after)).toEqual([]);
    expect(new URL(page.url()).pathname).toBe('/');
    expect((await someone.browser.cookies()).map(({ name }) => name)).toEqual(['known']);
  },
});
