import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { count, expectPage, hold, signIn, signInRequest } from './stage/steps.ts';

export default flow({
  goal: 'Somebody closes the window that asks to sign in again: the page stays as it is, and a button brings the window back.',
  example: true,
  run: async ({ person, account, picture, pass }) => {
    const [someone, own] = [await person(), await account()];
    const page = await someone.open('/example');
    await signIn(page, own);
    await expectPage(page, '留言');
    await page.getByLabel('新留言').fill('明天再说。');
    await pass(61);
    someone.expect('401 POST /api/v1/example');
    const save = page.getByRole('button', { name: '保存', exact: true });
    await save.click();
    const window = page.getByRole('dialog', { name: '登录已失效，请重新登录' });
    await expect(window).toBeVisible();
    const close = window.getByRole('button', { name: '关闭', exact: true });
    await close.click();
    await expect(window).toHaveCount(0);
    await expectPage(page, '留言');
    await expect(save).toBeFocused();
    await expect(page.getByRole('alert')).toContainText('登录已失效。');
    await expect(page.getByLabel('新留言')).toHaveValue('明天再说。');
    expect(count(someone, 'POST /api/v1/example')).toBe(1);
    await picture(page, 'window-closed');

    // the way back stands with the message. Closing the window while it signs in ends that too
    const again = page.getByRole('button', { name: '重新登录', exact: true });
    await again.click();
    await expect(window).toBeVisible();
    await window.getByLabel('密码', { exact: true }).fill(own.password);
    const signing = await hold(page, signInRequest);
    await page.keyboard.press('Enter');
    await signing.asked;
    const ended = page.waitForEvent('requestfailed', (request) => request.url().endsWith('/api/v1/session'));
    await close.click();
    expect((await ended).failure()?.errorText).toBe('net::ERR_ABORTED');
    signing.release();
    await expect(window).toHaveCount(0);

    await again.click();
    await expect(window).toBeVisible();
    await window.getByLabel('密码', { exact: true }).fill(own.password);
    await page.keyboard.press('Enter');
    await expect(page.getByText(`${own.email}：明天再说。`)).toBeVisible();
    // that button is gone with its message, and the keyboard is at the one that stays
    await expect(again).toHaveCount(0);
    await expect(page.getByRole('button', { name: '已保存', exact: true })).toBeFocused();
  },
});
