import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import { expectPage, expectSignInScreen, sessionRequest, signIn } from './stage/steps.ts';

export default flow({
  goal: 'Until the panel has said who is signed in, neither a page nor the sign-in screen is seen.',
  run: async ({ person, account, picture }) => {
    const [someone, own] = [await person(), await account({ operator: true })];
    const seen = `[...document.querySelectorAll('h1, h2, nav, header, form, a, button')].length`;
    for (const path of ['/lines', '/admin/nodes']) {
      for (const isSignedIn of [false, true]) {
        const held = Promise.withResolvers<undefined>();
        await someone.browser.route('**/api/v1/session', async (route) => {
          if (route.request().method() === 'GET') await held.promise;
          await route.continue();
        });
        const page = await someone.open(path);
        await expect(page.getByRole('status')).toBeVisible();
        await expect.poll(() => someone.requests.at(-1)).toBeDefined();
        // the code of the page has had its time to come
        await page.waitForLoadState('load');
        await page.waitForTimeout(400);
        expect(await page.evaluate(seen)).toBe(0);
        expect(someone.requests).toContain(sessionRequest);
        if (path === '/lines' && isSignedIn) await picture(page, 'not-known-yet');
        held.resolve(undefined);
        if (isSignedIn) await expectPage(page, path === '/lines' ? '线路' : '节点');
        else {
          await expectSignInScreen(page);
          await signIn(page, own);
          await expectPage(page, path === '/lines' ? '线路' : '节点');
        }
        await someone.browser.unrouteAll();
        if (path === '/lines' || !isSignedIn) continue;
        await page.close();
      }
      await someone.browser.clearCookies({ name: 'session' });
    }
  },
});
