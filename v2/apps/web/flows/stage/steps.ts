/** What people do in many flows. The words are written out here and not read from the wording, so a wrong one is seen. */
import type { BrowserContext, Locator, Page } from 'playwright';
import { expect } from './expect.ts';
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

type Login = Pick<Account, 'email' | 'password'>;

export async function fillIn(page: Page, { email, password }: Login): Promise<void> {
  const form = signInForm(page);
  await form.email.fill(email);
  await form.password.fill(password);
}

/** Fills in the form and sends it. */
export async function signIn(page: Page, login: Login): Promise<void> {
  await fillIn(page, login);
  await signInForm(page).button.click();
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

/** Requests that a flow keeps for as long as it likes, before the server hears of them. */
export interface Held {
  /** The first one is there. */
  readonly asked: Promise<unknown>;
  /** Lets go of them, and of all that come later. */
  readonly release: () => void;
}

/**
 * Keeps every request of this kind, such as "POST /api/v1/session", until it is released. What has to happen while one
 * is under way happens for certain then, however slow the machine is.
 */
export async function hold(
  from: Page | BrowserContext,
  request: string,
  { butFirst = 0 }: { /** How many go through before that. */ readonly butFirst?: number } = {},
): Promise<Held> {
  const [asked, released] = [Promise.withResolvers<undefined>(), Promise.withResolvers<undefined>()];
  const [method, path] = request.split(' ');
  let came = 0;
  await from.route(`**${path}`, async (route) => {
    if (route.request().method() === method && ++came > butFirst) {
      asked.resolve(undefined);
      await released.promise;
    }
    await route.fallback();
  });
  return {
    asked: asked.promise,
    release: () => {
      released.resolve(undefined);
    },
  };
}

/**
 * Waits until the browser has told of everything that the page sent so far: requests are told of in their order, and
 * this sends one more. What a flow has not heard of by then was not sent.
 */
export async function hearAll(page: Page): Promise<void> {
  const last = `/icon.svg?${crypto.randomUUID()}`;
  await Promise.all([
    page.waitForResponse((response) => response.url().endsWith(last)),
    page.evaluate(`fetch(${JSON.stringify(last)}).then((answer) => answer.text()).then(() => null)`),
  ]);
}

/** Every text that the page has in its memory, once what is no longer used is gone. */
async function memoryOf(page: Page): Promise<string[]> {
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
  return strings.map(String);
}

/**
 * Waits until the page has those of these texts in its memory that are `left`, and no other. They are given with what
 * each is called. The browser lets go of what nobody uses any more in its own time, so one look could come too soon.
 */
export async function expectInMemory(
  page: Page,
  texts: Readonly<Record<string, string>>,
  left: readonly string[],
): Promise<void> {
  const found = async (): Promise<string[]> => {
    const all = await memoryOf(page);
    return Object.keys(texts).filter((name) => all.some((one) => one.includes(texts[name] ?? '')));
  };
  await expect.poll(found, { message: 'in the memory of the page', timeout: 12_000 }).toEqual(left);
}
