import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { expectPage, expectSignInScreen, hold, sessionRequest, signIn, signInForm } from './stage/steps.ts';

export default flow({
  goal: 'The server is away when the page asks who is signed in, and when somebody signs in: each time it says so, and goes on later.',
  run: async ({ person, account, world, picture }) => {
    const [someone, own] = [await person(), await account()];
    someone.expect('no answer GET /api/v1/session', 'no answer POST /api/v1/session');
    // the page is there, and then the server goes
    const question = await hold(someone.browser, sessionRequest);
    const page = await someone.open('/lines');
    await question.asked();
    await someone.hasFiles();
    await world.server.cut();
    question.release();
    await expect(page.getByRole('alert')).toHaveText('连不上服务器，请检查网络。');
    await expect(signInForm(page).button).toHaveCount(0);
    await expect(page.getByRole('navigation')).toHaveCount(0);
    await picture(page, 'server-away');
    const again = page.getByRole('button', { name: '重试', exact: true });
    await Promise.all([page.waitForEvent('requestfailed'), again.click()]);
    await expect(again).toBeEnabled();
    await expect(page.getByRole('alert')).toHaveText('连不上服务器，请检查网络。');
    await world.server.mend();
    await again.click();
    await expectSignInScreen(page);

    await someone.hasFiles('sign-in-screen');
    await world.server.cut();
    await signIn(page, own);
    await expect(page.getByText('连不上服务器，请检查网络。')).toBeVisible();
    await expect(signInForm(page).email).toHaveValue(own.email);
    await expect(signInForm(page).password).toHaveValue(own.password);
    await picture(page, 'server-away-at-sign-in');
    await world.server.mend();
    await signInForm(page).button.click();
    await expectPage(page, '线路');
  },
});
