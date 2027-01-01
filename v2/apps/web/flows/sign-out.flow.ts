import type { Locator, Page } from 'playwright';
import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { accountMenu, expectInMemory, expectPage, expectSignInScreen, signIn, signOut } from './stage/steps.ts';

/** Pushes a message up and out of the window, as one does with a finger. */
async function pushAway(page: Page, message: Locator): Promise<void> {
  const box = await message.boundingBox();
  if (!box) throw new Error('the message is not there');
  const middle = box.x + box.width / 2;
  await page.mouse.move(middle, box.y + box.height - 2);
  await page.mouse.down();
  await page.mouse.move(middle, 2, { steps: 5 });
  await page.mouse.up();
  await expect(message).toHaveCount(0);
}

export default flow({
  goal: 'Signing out ends in the sign-in screen with nothing of the account in memory. When it fails, it says so and changes nothing.',
  example: true,
  run: async ({ person, account, world, picture, size }) => {
    const [someone, own] = [await person(), await account()];
    const page = await someone.open('/example');
    await signIn(page, own);
    await expectPage(page, '留言');
    await page.getByLabel('新留言').fill('不给别人看的话');
    await page.getByRole('button', { name: '保存', exact: true }).click();
    await expect(page.getByText(`${own.email}：不给别人看的话`)).toBeVisible();
    // the search is a real one: while somebody is signed in, it finds them. Their password is gone already
    const { email, name, password } = own;
    await expectInMemory(page, { email, note: '不给别人看的话', password }, ['email', 'note']);

    // what comes after the page is there too
    await someone.hasFiles('account-menu', 'sign-in-window');
    await world.server.cut();
    someone.expect('no answer DELETE /api/v1/session');
    await signOut(page);
    const message = page.getByRole('listitem').filter({ hasText: '没有退出登录' });
    await expect(message).toBeVisible();
    // it stays for as long as the pointer is on it
    await message.hover();
    await expectPage(page, '留言');
    await expect(page.getByText(`${own.email}：不给别人看的话`)).toBeVisible();
    await picture(page, 'sign-out-failed');
    await world.server.mend();
    // on a phone it lies over the button of the account menu, and would be in the way until it goes by itself
    if (size.isPhone) await pushAway(page, message);
    await expect(accountMenu(page)).toBeEnabled();

    await signOut(page);
    await expectSignInScreen(page);
    await expectInMemory(page, { email, name, note: '不给别人看的话' }, []);
    expect(new URL(page.url()).pathname).toBe('/');
    expect((await someone.browser.cookies()).map((cookie) => cookie.name)).toEqual(['known']);
  },
});
