import { settle } from '../tools/look.ts';
import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import {
  count,
  expectInMemory,
  expectPage,
  expectSignInWindow,
  expectToTypeAnew,
  signIn,
  signInForm,
  signInWindow,
} from './stage/steps.ts';

export default flow({
  goal: 'The session ends while somebody fills in a form. They sign in again in a window over it, and it is sent as typed.',
  example: true,
  run: async ({ person, account, password, picture, pass, size }) => {
    const [someone, own] = [await person(), await account()];
    const page = await someone.open('/example');
    await signIn(page, own);
    await expectPage(page, '留言');
    await page.getByLabel('新留言').fill('下午三点再联系我。');
    await pass(61);
    someone.expect('401 POST /api/v1/example', '401 POST /api/v1/session');
    await page.getByRole('button', { name: '保存', exact: true }).click();

    const window = signInWindow(page);
    await expectSignInWindow(page);
    const form = signInForm(page);
    // for this account and no other
    await expect(form.email).toHaveValue(own.email);
    await expect(form.email).toHaveAttribute('readonly');
    // it was not remembered before
    await expect(form.remember).not.toBeChecked();
    if (size.isPhone) {
      // the keyboard of a phone leaves about 500 of its 844 pixels. The window moves while it opens
      await settle(page);
      const box = await form.button.boundingBox();
      expect((box?.y ?? 844) + (box?.height ?? 0)).toBeLessThan(500);
    } else await expect(form.password).toBeFocused();
    const wrong = password();
    await form.password.fill(wrong);
    await form.button.click();
    await expect(form.password).toHaveAccessibleDescription('邮箱或密码不正确。请重新输入。');
    await expectToTypeAnew(page, wrong);
    await picture(page, 'window');
    await form.password.fill(own.password);
    await form.password.press('Enter');

    await expect(window).toHaveCount(0);
    await expect(page.getByText(`${own.email}：下午三点再联系我。`)).toBeVisible();
    await expect(page.getByLabel('新留言')).toHaveValue('下午三点再联系我。');
    // the keyboard is back at the button that was pressed, which says by now how it went
    await expect(page.getByRole('button', { name: '已保存', exact: true })).toBeFocused();
    await expectInMemory(page, { email: own.email, password: own.password, 'wrong password': wrong }, ['email']);
    // refused once, and sent once more
    expect(count(someone, 'POST /api/v1/example')).toBe(2);
  },
});
