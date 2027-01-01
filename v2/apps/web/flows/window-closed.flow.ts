import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { count, expectPage, signIn } from './stage/steps.ts';

export default flow({
  goal: 'Somebody closes the window that asks to sign in again: the page stays as it is, and says what became of the form.',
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
    await window.getByRole('button', { name: '关闭', exact: true }).click();
    await expect(window).toHaveCount(0);
    await expectPage(page, '留言');
    await expect(page.getByText('登录已失效，请重新登录。')).toBeVisible();
    await expect(page.getByLabel('新留言')).toHaveValue('明天再说。');
    expect(count(someone, 'POST /api/v1/example')).toBe(1);
    await picture(page, 'window-closed');

    // and there is a way back: sending it again asks again
    await save.click();
    await expect(window).toBeVisible();
    await window.getByLabel('密码', { exact: true }).fill(own.password);
    await page.keyboard.press('Enter');
    await expect(page.getByText(`${own.email}：明天再说。`)).toBeVisible();
  },
});
