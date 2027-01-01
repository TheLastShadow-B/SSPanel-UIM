import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import {
  count,
  expectPage,
  expectSignInScreen,
  fillIn,
  hearAll,
  hold,
  signInForm,
  signInRequest,
  signOut,
} from './stage/steps.ts';

export default flow({
  goal: 'Somebody corrects the password and presses again while a try is under way: that is sent when the try is refused, and only then.',
  run: async ({ person, account, password }) => {
    const [someone, own] = [await person(), await account()];
    someone.expect('401 POST /api/v1/session');
    const page = await someone.open('/');
    const form = signInForm(page);
    /** Sends the first of these, and types and sends the second while the server thinks about it. */
    const sendBoth = async (first: string, second: string) => {
      await fillIn(page, { ...own, password: first });
      const held = await hold(page, signInRequest);
      await form.password.press('Enter');
      await held.asked();
      await form.password.fill(second);
      await form.password.press('Enter');
      await form.password.press('Enter');
      return held;
    };
    const sent = async (): Promise<number> => {
      await hearAll(page);
      return count(someone, signInRequest);
    };

    // who goes on typing after that has not finished: nothing is sent, and nothing said about what is no longer there
    const first = await sendBoth(password(), own.password);
    await form.password.press('End');
    await form.password.press('Backspace');
    expect(await sent()).toBe(1);
    first.release();
    await expect(form.button).toBeVisible();
    expect(await sent()).toBe(1);
    await expect(form.password).not.toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByRole('alert')).toHaveCount(0);

    const second = await sendBoth(password(), own.password);
    expect(await sent()).toBe(2);
    second.release();
    await expectPage(page, '首页');
    expect(await sent()).toBe(3);

    // after a try that was right there is nothing left to send
    await signOut(page);
    await expectSignInScreen(page);
    const third = await sendBoth(own.password, password());
    third.release();
    await expectPage(page, '首页');
    expect(await sent()).toBe(4);
  },
});
