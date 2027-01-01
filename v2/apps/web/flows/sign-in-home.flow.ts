import { expect } from './stage/expect.ts';
import { flow } from './stage/flow.ts';
import type { Person } from './stage/person.ts';
import {
  count,
  expectPage,
  expectPath,
  expectSignInScreen,
  heading,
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
    // the same limit as for the page behind it, which web-build measures. Nothing of it is still to come
    await someone.hasFiles('sign-in-screen');
    expect(await downloaded(someone)).toBeLessThanOrEqual(200_000);
    if (size.isPhone) {
      // what a keyboard leaves of the window of a phone: about 500 of its 844 pixels
      const box = await form.button.boundingBox();
      expect((box?.y ?? 844) + (box?.height ?? 0)).toBeLessThan(500);
    }

    await signIn(page, own);
    await expectPage(page, '首页');
    await expectPath(page, '/');
    await expect(page).toHaveTitle('首页 · Example Panel');
    // the form had the keyboard and is gone; the name of the page has it, so that a screen reader says where one is
    await expect(heading(page, '首页')).toBeFocused();
    await expect(heading(page, '首页')).toHaveCSS('outline-style', 'none');
    expect([count(someone, sessionRequest), count(someone, signInRequest)]).toEqual([1, 1]);
  },
});

/** How many bytes this browser had to load so far, without the answers of the API, when they are compressed with gzip. */
async function downloaded({ requests, browser }: Person): Promise<number> {
  const files = requests.filter((request) => !request.includes('/api/')).map((request) => request.replace('GET ', ''));
  const headers = { 'accept-encoding': 'gzip' };
  const answers = await Promise.all(files.map((file) => browser.request.get(file, { headers })));
  return answers.reduce((bytes, answer) => bytes + Number(answer.headers()['content-length']), 0);
}
