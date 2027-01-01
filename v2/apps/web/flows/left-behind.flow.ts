import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { count, expectPage, hearAll, heading, signIn } from './stage/steps.ts';

export default flow({
  goal: 'The session ends, and somebody goes back while the window is open. What they changed there is not sent behind their back, and they hear so.',
  example: true,
  run: async ({ person, account, picture, pass }) => {
    const [someone, own] = [await person(), await account()];
    const page = await someone.open('/');
    const window = page.getByRole('dialog', { name: '登录已失效，请重新登录' });
    const lost = page.getByText('刚才的修改没有保存。', { exact: true });
    await signIn(page, own);
    await expectPage(page, '首页');
    // as a link of the app does it: nothing is loaded anew
    const goToNotes = (): Promise<unknown> => page.evaluate(`history.pushState({}, '', '/example')`);
    /** Goes back with the window open, and signs in there. The page before has the keyboard then. */
    const goBackAndSignIn = async (): Promise<void> => {
      await expect(window).toBeVisible();
      await page.goBack();
      await expect(page.locator('h1')).toHaveText('首页');
      // the session has ended on this page as well
      await expect(window).toBeVisible();
      await window.getByLabel('密码', { exact: true }).fill(own.password);
      await page.keyboard.press('Enter');
      await expect(window).toHaveCount(0);
      await expect(heading(page, '首页')).toBeFocused();
    };

    // who only wanted to read has lost nothing
    await pass(61);
    someone.expect('401 GET /api/v1/example');
    await goToNotes();
    await goBackAndSignIn();
    await hearAll(page);
    await expect(lost).toHaveCount(0);

    await goToNotes();
    await expectPage(page, '留言');
    await page.getByLabel('新留言').fill('走了以后不要发。');
    await pass(61);
    someone.expect('401 POST /api/v1/example');
    await page.getByRole('button', { name: '保存', exact: true }).click();
    await goBackAndSignIn();
    await expect(lost).toBeVisible();
    await picture(page, 'left-behind');
    await hearAll(page);
    expect(count(someone, 'POST /api/v1/example')).toBe(1);
    await goToNotes();
    await expect(page.getByText(`${own.email}：还没有留言。`)).toBeVisible();
  },
});
