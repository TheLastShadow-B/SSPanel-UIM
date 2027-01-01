import type { Page } from 'playwright';
import { expect } from './stage/expect.ts';
import { flow, type Account } from './stage/flow.ts';
import { expectPage, expectSignInScreen, signIn, signOut } from './stage/steps.ts';

/** Watches from the first moment of every page whether something of the account is drawn, even for a moment. */
async function watchFor(page: Page, { email }: Account): Promise<void> {
  await page.addInitScript(
    `new MutationObserver(() => {
      if (document.body?.innerText.includes(${JSON.stringify(email)})) console.error('something of the account is seen');
    }).observe(document, { childList: true, subtree: true, characterData: true })`,
  );
}

export default flow({
  goal: 'After signing out, "back" and "forward" show nothing of the account.',
  example: true,
  run: async ({ person, account, world }) => {
    const [someone, own] = [await person(), await account()];
    const page = await someone.open('/');
    await signIn(page, own);
    await expectPage(page, '首页');
    // one page that the app went to by itself, and one that the browser loaded
    await page.getByRole('link', { name: '线路' }).click();
    await expectPage(page, '线路');
    await page.goto('/example');
    await expect(page.getByText(own.email)).toBeVisible();
    await signOut(page);
    await expectSignInScreen(page);
    await watchFor(page, own);
    await page.goBack();
    await expectSignInScreen(page);
    await page.goBack();
    await expectSignInScreen(page);
    await page.goForward();
    await expectSignInScreen(page);
    await page.goForward();
    await expectSignInScreen(page);

    // A browser can also bring a page back as it was, with all that it held. This one never does that by itself while
    // it is steered, so the page is told that it happened.
    await page.close();
    const other = await someone.open('/example');
    await signIn(other, own);
    await expect(other.getByText(own.email)).toBeVisible();
    const headers = { origin: world.address, 'x-csrf-token': await tokenOf(other) };
    expect((await someone.browser.request.delete('/api/v1/session', { headers })).status()).toBe(204);
    await other.evaluate(`dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))`);
    await expectSignInScreen(other);
    await expect(other.getByText(own.email)).toHaveCount(0);
  },
});

const tokenOf = (page: Page): Promise<string> =>
  page.evaluate<string>(`fetch('/api/v1/session').then((answer) => answer.json()).then(({ data }) => data.csrf_token)`);
