import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { expectPage, expectSignInScreen, signIn, signInForm } from './stage/steps.ts';

export default flow({
  goal: 'Loading the page again keeps the session. Without "remember" it ends after an hour, with it after days.',
  run: async ({ person, account, pass }) => {
    const [brief, lasting] = [await person(), await person()];
    const own = await account();
    const [one, other] = [await brief.open('/lines'), await lasting.open('/lines')];
    await signIn(one, own);
    await signInForm(other).remember.click();
    await signIn(other, own);
    for (const page of [one, other]) {
      await expectPage(page, '线路');
      await page.reload();
      await expectPage(page, '线路');
    }

    await pass(61);
    await Promise.all([one.reload(), other.reload()]);
    await expectSignInScreen(one);
    expect(new URL(one.url()).pathname).toBe('/lines');
    await expectPage(other, '线路');
    await pass(6 * 24 * 60);
    await other.reload();
    await expectPage(other, '线路');
    await pass(24 * 60);
    await other.reload();
    await expectSignInScreen(other);
  },
});
