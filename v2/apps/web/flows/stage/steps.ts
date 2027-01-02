/** What people do in many flows. The words are written out here and not read from the wording, so a wrong one is seen. */
import type { BrowserContext, Locator, Page } from 'playwright';
import { patienceMs } from '../../tools/steps.ts';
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

/** The address of the page, which can be another one a moment after the page is there. */
export const expectPath = (page: Page, path: string): Promise<void> =>
  expect.poll(() => new URL(page.url()).pathname, 'the address of the page').toBe(path);

/** The window over a page whose session has ended. */
export const signInWindow = (page: Page): Locator => page.getByRole('dialog', { name: '登录已失效，请重新登录' });

/**
 * That window is there, and has the keyboard. It takes the keyboard a moment after it can be seen, and nobody types as
 * fast as a flow does: what it types before that goes elsewhere.
 */
export async function expectSignInWindow(page: Page): Promise<void> {
  await expect(signInWindow(page)).toBeVisible();
  await expect(signInWindow(page).and(page.locator(':focus-within'))).toBeVisible();
}

/** Types the password into that window and sends it with the keyboard. */
export async function signInAgain(page: Page, { password }: Pick<Login, 'password'>): Promise<void> {
  await expectSignInWindow(page);
  const field = signInWindow(page).getByLabel('密码', { exact: true });
  await field.fill(password);
  await field.press('Enter');
}

/**
 * The password was refused: its field has the keyboard, and what is in it is selected, so that the next letter begins a
 * new one. That comes a moment after the message. What is typed before it goes elsewhere, or after the old password.
 */
export async function expectToTypeAnew(page: Page, refused: string): Promise<void> {
  await expect(signInForm(page).password).toBeFocused();
  const selected = `(({ value, selectionStart, selectionEnd }) => value.slice(selectionStart, selectionEnd))(document.activeElement)`;
  await expect.poll(() => page.evaluate<string>(selected), 'what is selected in the field').toBe(refused);
}

/** Writes down what a screen reader says by itself: what comes into a live region that is not hidden from it. */
const writeDownWhatIsSaid = `(() => {
    globalThis.saidByItself = [];
    const regionOf = (node) =>
      (node instanceof Element ? node : node.parentElement)?.closest('[aria-live], [role=status], [role=alert], [role=log]');
    new MutationObserver((changes) => {
      const regions = new Set();
      for (const { target, addedNodes } of changes) {
        regions.add(regionOf(target));
        for (const added of addedNodes) {
          if (!(added instanceof Element)) continue;
          for (const one of [added, ...added.querySelectorAll('*')]) regions.add(regionOf(one));
        }
      }
      for (const region of regions) {
        if (!region?.isConnected || region.getAttribute('aria-live') === 'off') continue;
        if (region.closest('[aria-hidden=true]')) continue;
        const text = region.textContent.replaceAll(/\\s+/g, ' ').trim();
        if (text !== '') saidByItself.push(text);
      }
    }).observe(document, { childList: true, characterData: true, subtree: true });
  })()`;

/**
 * Listens to the page from now on, and from the first moment of every page that is loaded after this. What comes back
 * tells what was said since it was asked the last time.
 */
export async function listen(page: Page): Promise<() => Promise<readonly string[]>> {
  await page.addInitScript(writeDownWhatIsSaid);
  await page.evaluate(writeDownWhatIsSaid);
  return () => page.evaluate<readonly string[]>('saidByItself.splice(0)');
}

/** How often this was asked for. */
export const count = (person: Person, request: string): number =>
  person.requests.filter((one) => one === request).length;

/** Requests that a flow keeps for as long as it likes, before the server hears of them. */
export interface Held {
  /** Waits until the first one is there. */
  readonly asked: () => Promise<void>;
  /** Lets go of them, and of all that come later. */
  readonly release: () => void;
}

/**
 * Keeps every request of this kind, such as "POST /api/v1/session", until it is released. What has to happen while one
 * is under way happens for certain then, however slow the machine is.
 *
 * It ends when that holds: the browser says so a moment before its pages do it. A request in between, such as one that
 * the next line of a flow causes, goes to the server as ever, and nobody is told of it. So nothing that the flow counts
 * may be under way when this begins.
 */
export async function hold(
  from: Page | BrowserContext,
  request: string,
  { butFirst = 0 }: { /** How many go through before that. */ readonly butFirst?: number } = {},
): Promise<Held> {
  const released = Promise.withResolvers<undefined>();
  const [method, path] = request.split(' ');
  let came = 0;
  await from.route(`**${path}`, async (route) => {
    if (route.request().method() === method && ++came > butFirst) await released.promise;
    await route.fallback();
  });
  await Promise.all(('pages' in from ? from.pages() : [from]).map(keepsRequests));
  return {
    asked: () => expect.poll(() => came > butFirst, `${request} is asked for`).toBe(true),
    release: () => {
      released.resolve(undefined);
    },
  };
}

/** Lets the page ask for something that no flow cares about. Each time it is another address. */
const askFor = (page: Page, address: string): Promise<unknown> =>
  page.evaluate(`fetch(${JSON.stringify(address)}).then((answer) => answer.text()).then(() => null)`);
const newAddress = (): string => `/icon.svg?${crypto.randomUUID()}`;
/** Whether the stage asked for this itself, and no page. */
export const isOfTheStage = (url: string): boolean => url.includes('/icon.svg?');

/** Waits until the requests of this page come by here, after `route`. The page asks until one does. */
export async function keepsRequests(page: Page): Promise<void> {
  const address = newAddress();
  let isKept = false;
  await page.route(
    (url) => url.href.endsWith(address),
    (route) => {
      isKept = true;
      return route.fulfill({ status: 204 });
    },
  );
  const ask = async (): Promise<boolean> => {
    await askFor(page, address);
    return isKept;
  };
  await expect.poll(ask, 'the browser keeps the requests of the page').toBe(true);
}

/**
 * Waits until the browser has told of everything that the page sent so far: requests are told of in their order, and
 * this sends one more. What a flow has not heard of by then was not sent. That one needs no answer, so the panel can be
 * away.
 */
export async function hearAll(page: Page): Promise<void> {
  const last = newAddress();
  await Promise.all([
    page.waitForRequest((request) => request.url().endsWith(last)),
    page.evaluate(`void fetch(${JSON.stringify(last)}).catch(() => null)`),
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
  // each look takes a picture of the whole memory, which is the slowest thing that a flow does
  await expect.poll(found, { message: 'in the memory of the page', timeout: 2 * patienceMs }).toEqual(left);
}
