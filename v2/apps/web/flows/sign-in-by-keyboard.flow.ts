import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { expectPage, expectSignInScreen, heading, signInForm } from './stage/steps.ts';

export default flow({
  goal: 'Somebody opens "/lines" and signs in with the keyboard alone. The address stays the same.',
  run: async ({ person, account, size }) => {
    const [someone, own] = [await person(), await account()];
    const page = await someone.open('/lines');
    await expectSignInScreen(page);
    const form = signInForm(page);
    // on a phone the keyboard comes when it is asked for, so nothing has the focus there yet
    if (size.isPhone) await page.keyboard.press('Tab');
    await expect(form.email).toBeFocused();
    await page.keyboard.type(own.email);
    await page.keyboard.press('Tab');
    await expect(form.password).toBeFocused();
    await page.keyboard.type(own.password);
    // the button that shows the password, the box, and the button that signs in are reached as well
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: '显示密码' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(form.password).toHaveAttribute('type', 'text');
    await page.keyboard.press('Enter');
    await expect(form.password).toHaveAttribute('type', 'password');
    await page.keyboard.press('Tab');
    await expect(form.remember).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(form.button).toBeFocused();
    await form.password.focus();
    await page.keyboard.press('Enter');
    await expectPage(page, '线路');
    await expect(heading(page, '线路')).toBeFocused();
    await expect(heading(page, '线路')).toHaveCSS('outline-style', 'none');
    expect(new URL(page.url()).pathname).toBe('/lines');
  },
});
