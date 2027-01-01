import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { expectPage, signIn, signInForm } from './stage/steps.ts';

export default flow({
  goal: 'Somebody types a wrong password, is told so next to it, with everything as typed, and then types the right one.',
  run: async ({ person, account, password, picture }) => {
    const [someone, own, wrong] = [await person(), await account(), password()];
    someone.expect('401 POST /api/v1/session');
    const page = await someone.open('/');
    const form = signInForm(page);
    await form.email.fill(own.email);
    // other letters take another height, so those of the panel have to be there
    await page.evaluate('document.fonts.ready.then(() => null)');
    const [emailBefore, passwordBefore] = [await form.email.boundingBox(), await form.password.boundingBox()];
    await signIn(page, { email: own.email, password: wrong });

    // the words of an ended session, which has the same status, would be wrong here
    await expect(form.password).toHaveAccessibleDescription('邮箱或密码不正确。请重新输入。');
    // it is told with the field, which gets the keyboard, and not a second time by itself
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page.getByText('登录已失效')).toHaveCount(0);
    await expect(form.email).toHaveValue(own.email);
    await expect(form.password).toHaveValue(wrong);
    await expect(form.password).toBeFocused();
    expect(await page.evaluate('[document.activeElement.selectionStart, document.activeElement.selectionEnd]')).toEqual(
      [0, wrong.length],
    );
    // the message makes room for itself below the password, and nothing above it moves
    expect(await form.email.boundingBox()).toEqual(emailBefore);
    expect(await form.password.boundingBox()).toEqual(passwordBefore);
    await picture(page, 'wrong-password');

    // it is selected, so typing replaces it. The keyboard is in the field when it is wrong again: now the message speaks
    await page.keyboard.type(password());
    await expect(page.getByText('邮箱或密码不正确')).toHaveCount(0);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('alert')).toHaveText('邮箱或密码不正确。请重新输入。');
    await expect(form.password).toHaveAccessibleDescription('');
    await page.keyboard.type(own.password);
    await page.keyboard.press('Enter');
    await expectPage(page, '首页');
  },
});
