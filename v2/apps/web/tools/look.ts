/** What the checks that look at the built apps share: the devices, and opening one page the way a person would. */
import { availableParallelism } from 'node:os';
import type { Browser, BrowserContextOptions, Page } from 'playwright';
import { Late, named, within } from './limits.ts';
import { serve, type Site } from './open.ts';
import { patienceMs, steps, type Step } from './steps.ts';

export interface Look {
  readonly name: string;
  readonly problems: readonly string[];
  /** The time for the whole page was over before anything was found. */
  readonly late?: boolean;
}

export interface Device {
  readonly width: number;
  readonly height: number;
  readonly phone: boolean;
  readonly colorScheme: 'light' | 'dark';
}

/** Both widths, each in light and in dark. */
export const devices: readonly Device[] = [
  { width: 390, height: 844, phone: true },
  { width: 1440, height: 900, phone: false },
].flatMap((size) => (['light', 'dark'] as const).map((colorScheme) => ({ ...size, colorScheme })));

/** How long the whole of a page may take. Only for one that hangs. */
const longestMs = 60_000;

/** Everything the page says or does that it should not. */
function watch(page: Page, origin: string): string[] {
  const problems: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') problems.push(`console: ${message.text()}`);
  });
  page.on('pageerror', (error) => problems.push(`exception: ${error.message}`));
  page.on('request', (request) => {
    if (new URL(request.url()).origin !== origin) problems.push(`asks another server: ${request.url()}`);
  });
  return problems;
}

/**
 * Waits until nothing moves any more and every letter has its shape, so that a half faded window is not judged. It is a
 * fault when that does not come. The result is thrown away in the browser: an animation leads to the whole page, and
 * copying that out never ends.
 */
export async function settle(page: Page): Promise<void> {
  await page.evaluate(`Promise.race([
    new Promise((_, late) => setTimeout(() => late(new Error('something on the page never stops moving')), ${patienceMs})),
    Promise.all([
      document.fonts.ready,
      ...document
        .getAnimations()
        .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
        .map((animation) => animation.finished.catch(() => null)),
    ]),
  ]).then(() => null)`);
}

/**
 * Does something with the page while nothing on it moves, and gives what came of it. A message goes by itself after 8
 * seconds, and it can begin to just then. What was found of a half faded message says nothing, so it is done again.
 */
export async function whileStill<Result>(page: Page, work: () => Promise<Result>): Promise<Result> {
  await page.evaluate(`if (!('hasMoved' in window)) {
    for (const begin of ['transitionrun', 'animationstart']) addEventListener(begin, () => { window.hasMoved = true; }, true);
  }`);
  for (;;) {
    await page.evaluate('window.hasMoved = false');
    await settle(page);
    const result = await work();
    if (!(await page.evaluate<boolean>('window.hasMoved'))) return result;
  }
}

/** Makes the window as high as the page: what stays in place would else stand in the middle of the picture. */
export async function showWholePage(page: Page, { width, height }: Device): Promise<void> {
  const whole = await page.evaluate<number>('document.documentElement.scrollHeight');
  await page.setViewportSize({ width, height: Math.max(height, whole) });
}

/**
 * Opens a page in a browser profile of its own, because pages that share one get in each other's way. "work" goes to the
 * address, and adds what is wrong to the problems. However a page hangs, this comes to its end.
 */
export async function visit(
  browser: Browser,
  { name, address, failed }: { readonly name: string; readonly address: string; readonly failed?: string | undefined },
  options: BrowserContextOptions,
  work: (page: Page, problems: string[]) => Promise<void>,
): Promise<Look> {
  return named(name, async () => {
    const context = await browser.newContext({ locale: 'zh-CN', ...options });
    context.setDefaultTimeout(patienceMs);
    const page = await context.newPage();
    const problems = watch(page, new URL(address).origin);
    let late = false;
    try {
      await within(longestMs, work(page, problems));
    } catch (error) {
      late = error instanceof Late && problems.length === 0;
      const words = String(error).split('\n').slice(0, 3).join(' ');
      problems.push(error instanceof Late ? error.message : `it could not be done: ${words}`);
      if (failed !== undefined) await page.screenshot({ path: failed }).catch(() => null);
    }
    // closing the page is not what ends the work when it is late: what is under way in a closed page may never end
    await within(patienceMs, context.close()).catch((error: unknown) => problems.push(`its end: ${String(error)}`));
    return { name, problems, late };
  });
}

/** One look at one step. "judge" says what is wrong with the page once everything on it is done. */
export async function look(
  browser: Browser,
  { name, address, step, device }: Scene,
  judge: (page: Page) => Promise<readonly string[]>,
  { calm = false, failed }: { readonly calm?: boolean; readonly failed?: string } = {},
): Promise<Look> {
  const { width, height, phone, colorScheme } = device;
  const options: BrowserContextOptions = {
    viewport: { width, height },
    colorScheme,
    isMobile: phone,
    hasTouch: phone,
    reducedMotion: calm ? 'reduce' : 'no-preference',
  };
  return visit(browser, { name, address, failed }, options, async (page, problems) => {
    await page.goto(new URL(step.path, address).href);
    // not by its role: an open item covers the page on a phone, and the heading is then hidden from everybody
    await page.locator('h1').waitFor();
    await step.act?.(page);
    await settle(page);
    problems.push(...(await judge(page)));
  });
}

/**
 * Looks at all pages, a few at a time. One that only took too long gets a second look at the end, when no other page is
 * open: a page that hangs hangs again, one that had to wait for a busy machine does not. Whatever else was found stays.
 */
export async function lookAtAll(jobs: readonly (() => Promise<Look>)[], most: number): Promise<Look[]> {
  const again: (() => Promise<Look>)[] = [];
  const looks = await pool(
    jobs.map((job) => async () => {
      const first = await job();
      if (first.late) again.push(job);
      return first;
    }),
    most,
  );
  return [...looks.filter(({ late }) => !late), ...(await pool(again, 1))];
}

/**
 * Does the jobs, a few at a time: more pages at once than the machine has cores for would only be late, and each takes
 * about 100 MB of the memory that all checks of a run share.
 */
export async function pool<Result>(jobs: readonly (() => Promise<Result>)[], most: number): Promise<Result[]> {
  const results: Result[] = [];
  const left = [...jobs];
  const work = async (): Promise<void> => {
    for (let job = left.shift(); job; job = left.shift()) results.push(await job());
  };
  await Promise.all(Array.from({ length: Math.min(most, availableParallelism() * 2) }, work));
  return results;
}

export interface Scene {
  readonly name: string;
  readonly address: string;
  readonly step: Step;
  readonly device: Device;
}

/** The sample pages with made-up data, each step of them on every device it is meant for. */
export async function openScenes(
  folder: string,
  wanted: (step: Step) => boolean = () => true,
): Promise<{ readonly scenes: readonly Scene[]; readonly close: () => void }> {
  const scenes: Scene[] = [];
  const sites: Site[] = [];
  for (const target of ['customer-sample', 'admin-sample'] as const) {
    const site = await serve(target, folder);
    sites.push(site);
    for (const device of devices) {
      for (const step of steps[target]) {
        if ((step.only !== undefined && step.only !== device.width) || !wanted(step)) continue;
        const name = `${target}-${step.name}-${device.width}-${device.colorScheme}`;
        scenes.push({ name, address: site.address, step, device });
      }
    }
  }
  return {
    scenes,
    close: () => {
      for (const site of sites) site.close();
    },
  };
}
