import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { expectPage, expectSignInScreen, hearAll, hold, sessionRequest, signIn } from './stage/steps.ts';

/** The code of the pages that are opened here, of the sign-in screen and of the account menu. */
const part = /assets\/(?:lines|nodes|sign-in-screen|account-menu)-/;
const seen = `document.querySelectorAll('h1, h2, nav, header, form, a, button').length`;

export default flow({
  goal: 'Until the panel has said who is signed in, neither a page nor the sign-in screen is seen.',
  run: async ({ person, account, picture }) => {
    const own = await account({ operator: true });
    for (const [path, name] of [
      ['/lines', '线路'],
      ['/admin/nodes', '节点'],
    ] as const) {
      const someone = await person();
      for (const isSignedIn of [false, true]) {
        const before = someone.requests.length;
        const parts = (): string[] => someone.requests.slice(before).filter((request) => part.test(request));
        const question = await hold(someone.browser, sessionRequest);
        const page = await someone.open(path);
        await question.asked();
        await expect(page.getByRole('status')).toBeVisible();
        // nothing is there, and nothing is on its way that could still appear
        await hearAll(page);
        expect(parts()).toEqual([]);
        expect(await page.evaluate(seen)).toBe(0);
        if (path === '/lines' && isSignedIn) await picture(page, 'not-known-yet');
        if (isSignedIn) question.release();
        else {
          // the code of the screen takes a while too. That is the same wait, said once: nothing is put in its place
          await page.evaluate(`document.querySelector('[role=status]').id = 'first'`);
          const screen = await hold(page, 'GET /assets/sign-in-screen-*.js');
          question.release();
          await screen.asked();
          await hearAll(page);
          await expect(page.locator('#first')).toBeVisible();
          screen.release();
          await expectSignInScreen(page);
          await signIn(page, own);
        }
        await expectPage(page, name);
        expect(parts()).not.toEqual([]);
        await page.close();
      }
    }
  },
});
