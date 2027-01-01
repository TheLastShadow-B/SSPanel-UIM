import { expect } from 'playwright/test';
import { flow } from './stage/flow.ts';
import {
  count,
  expectPage,
  expectSignInScreen,
  sessionRequest,
  signIn,
  signInForm,
  signInRequest,
} from './stage/steps.ts';

export default flow({
  goal: 'Somebody opens "/", signs in, and is there. The browser can fill in both fields.',
  run: async ({ person, account, picture, size }) => {
    const [someone, own] = [await person(), await account()];
    const page = await someone.open('/');
    await expectSignInScreen(page);
    await expect(page).toHaveTitle('登录 · Example Panel');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Example Panel');
    const form = signInForm(page);
    await expect(form.email).toHaveAttribute('autocomplete', 'username');
    await expect(form.password).toHaveAttribute('autocomplete', 'current-password');
    await expect(form.password).toHaveAttribute('type', 'password');
    await picture(page, 'sign-in');
    if (size.isPhone) {
      // what a keyboard leaves of the window of a phone: about 500 of its 844 pixels
      const box = await form.button.boundingBox();
      expect((box?.y ?? 844) + (box?.height ?? 0)).toBeLessThan(500);
    }

    await signIn(page, own);
    await expectPage(page, '首页');
    expect(new URL(page.url()).pathname).toBe('/');
    await expect(page).toHaveTitle('首页 · Example Panel');
    expect([count(someone, sessionRequest), count(someone, signInRequest)]).toEqual([1, 1]);
  },
});
