/** What people do in many flows. The words are written out here and not read from the wording, so a wrong one is seen. */
import type { Locator, Page } from 'playwright';
import { expect } from 'playwright/test';
import type { Account } from './flow.ts';
import type { Person } from './person.ts';

export const signInRequest = 'POST /api/v1/session';
export const sessionRequest = 'GET /api/v1/session';

/** The form to sign in: that of the screen, or that of the window when it is open. */
export const signInForm = (page: Page) => ({
  email: page.getByRole('textbox', { name: '邮箱', exact: true }),
  password: page.getByLabel('密码', { exact: true }),
  remember: page.getByRole('checkbox', { name: '记住此设备', exact: true }),
  button: page.getByRole('button', { name: '登录', exact: true }),
  working: page.getByRole('button', { name: '正在登录', exact: true }),
});

/** Fills in the form and sends it. */
export async function signIn(page: Page, { email, password }: Pick<Account, 'email' | 'password'>): Promise<void> {
  const form = signInForm(page);
  await form.email.fill(email);
  await form.password.fill(password);
  await form.button.click();
}

/** Where every page of the panel has its name. */
export const heading = (page: Page, name: string): Locator =>
  page.getByRole('heading', { name, exact: true, level: 1 });

export const accountMenu = (page: Page): Locator => page.getByRole('button', { name: '账户菜单', exact: true });

export async function signOut(page: Page): Promise<void> {
  await accountMenu(page).click();
  await page.getByRole('menuitem', { name: '退出登录', exact: true }).click();
}

/** Nobody is signed in: the form is there, and nothing of the frame around the pages. */
export async function expectSignInScreen(page: Page): Promise<void> {
  await expect(signInForm(page).button).toBeVisible();
  await expect(page.getByRole('navigation')).toHaveCount(0);
  await expect(accountMenu(page)).toHaveCount(0);
}

/** Somebody is signed in: the page is there with its menu, and nothing of the form. */
export async function expectPage(page: Page, name: string): Promise<void> {
  await expect(heading(page, name)).toBeVisible();
  await expect(accountMenu(page)).toBeVisible();
  await expect(signInForm(page).password).toHaveCount(0);
}

/** How often this was asked for. */
export const count = (person: Person, request: string): number =>
  person.requests.filter((one) => one === request).length;

/** Everything that the page has in its memory, once what is no longer used is gone. Says whether a text is in it. */
export async function memoryOf(page: Page): Promise<(text: string) => boolean> {
  const devtools = await page.context().newCDPSession(page);
  let snapshot = '';
  devtools.on('HeapProfiler.addHeapSnapshotChunk', ({ chunk }) => {
    snapshot += chunk;
  });
  await devtools.send('HeapProfiler.collectGarbage');
  await devtools.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false });
  await devtools.detach();
  const read: unknown = JSON.parse(snapshot);
  const strings = typeof read === 'object' && read !== null && 'strings' in read ? read.strings : undefined;
  if (!Array.isArray(strings)) throw new Error('the picture of the memory has no texts');
  const all = strings.map(String);
  return (text) => all.some((one) => one.includes(text));
}
