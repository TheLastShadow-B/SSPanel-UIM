/**
 * Opens the built apps in Chromium and looks at them: node apps/web/tools/a11y.ts <folder of the builds> <report>
 *
 * Every sample page is looked at in two widths, light and dark, and again with each window and menu open. Reported are
 * violations of the accessibility rules, anything the browser writes to its console as a warning or an error (a
 * violation of the security policy among them), and requests to other servers. Pictures go to screens/.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, resolve } from 'node:path';
import { AxeBuilder } from '@axe-core/playwright';
import type { Browser, Page } from 'playwright';
import { openBrowser, serve, type Site } from './open.ts';
import { readFirstPage } from './report.ts';
import { steps, type Step } from './steps.ts';

const [folder, reportFile] = process.argv.slice(2);
if (!folder || !reportFile) throw new Error('usage: a11y.ts <folder of the builds> <report>');
const screens = resolve(dirname(reportFile), 'screens');
rmSync(screens, { recursive: true, force: true });
mkdirSync(screens, { recursive: true });

export interface Look {
  readonly name: string;
  readonly problems: readonly string[];
}

const widths = [
  { width: 390, height: 844, phone: true },
  { width: 1440, height: 900, phone: false },
];
const schemes = ['light', 'dark'] as const;
const rules = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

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

async function violations(page: Page, step?: Step): Promise<string[]> {
  const axe = new AxeBuilder({ page }).withTags(rules);
  if (step?.popUp) axe.disableRules('region');
  const { violations: found } = await axe.analyze();
  return found.flatMap(({ id, help, nodes }) =>
    nodes.map(({ target, failureSummary = '' }) => {
      const why = failureSummary.split('\n')[1]?.trim() ?? '';
      return `${id}: ${help}, at ${target.join(' ')} ${why}`;
    }),
  );
}

/**
 * Waits until nothing moves any more, so that a half faded window is not judged. Gives up after two seconds. The
 * result is thrown away in the browser: an animation leads to the whole page, and copying that out never ends.
 */
async function settle(page: Page): Promise<void> {
  await page.evaluate(`Promise.race([
    new Promise((done) => setTimeout(done, 2000)),
    Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
        .map((animation) => animation.finished.catch(() => null)),
    ),
  ]).then(() => null)`);
}

/** Opens the first page of an app as it will be delivered, and compares what it loads with what the build said. */
async function firstPage(browser: Browser, address: string, target: 'customer' | 'admin'): Promise<Look> {
  const context = await browser.newContext({ locale: 'zh-CN' });
  context.setDefaultTimeout(8000);
  const page = await context.newPage();
  const problems = watch(page, new URL(address).origin);
  const loaded = new Set<string>();
  page.on('request', (request) => loaded.add(request.url().slice(address.length) || 'index.html'));
  await page.goto(address, { waitUntil: 'networkidle' });
  await page.locator('h1').waitFor();
  problems.push(...(await violations(page)));
  await context.close();
  loaded.delete('icon.svg');
  const [said, real] = [
    readFirstPage(resolve(folder ?? '', `${target}.json`)).join(', '),
    [...loaded].sort().join(', '),
  ];
  if (said !== real) problems.push(`the first page loads ${real}, but the build counted ${said}`);
  return { name: `${target}-first-page`, problems };
}

interface Device {
  readonly width: number;
  readonly height: number;
  readonly phone: boolean;
  readonly colorScheme: 'light' | 'dark';
}

/** One look, in a browser profile of its own: pages that share one get in each other's way. */
async function look(browser: Browser, address: string, step: Step, target: string, device: Device): Promise<Look> {
  const { width, height, phone, colorScheme } = device;
  const name = `${target}-${step.name}-${width}-${colorScheme}`;
  const context = await browser.newContext({
    viewport: { width, height },
    colorScheme,
    locale: 'zh-CN',
    isMobile: phone,
    hasTouch: phone,
  });
  // everything here is on this machine; what is not there after this long will not come
  context.setDefaultTimeout(8000);
  const page = await context.newPage();
  const problems = watch(page, new URL(address).origin);
  const late = setTimeout(() => {
    problems.push('it was not done after 20 seconds');
    void context.close();
  }, 20_000);
  try {
    await page.goto(new URL(step.path, address).href);
    // not by its role: an open item covers the page on a phone, and the heading is then hidden from everybody
    await page.locator('h1').waitFor();
    await step.act?.(page);
    await settle(page);
    problems.push(...(await violations(page, step)));
    if (step.picture) {
      // the window is made as high as the page: menus that stay in place would else stand in the middle of the picture
      if (step.act === undefined && step.picture !== 'window') {
        const whole = await page.evaluate<number>('document.documentElement.scrollHeight');
        await page.setViewportSize({ width, height: Math.max(height, whole) });
      }
      await page.screenshot({ path: resolve(screens, `${name}.png`) });
    }
  } catch (error) {
    problems.push(`it could not be done: ${String(error).split('\n').slice(0, 3).join(' ')}`);
    await page.screenshot({ path: resolve(screens, `failed-${name}.png`) }).catch(() => null);
  }
  clearTimeout(late);
  await context.close();
  return { name, problems };
}

/** Does the jobs, a few at a time. */
async function pool<Result>(jobs: readonly (() => Promise<Result>)[], places: number): Promise<Result[]> {
  const results: Result[] = [];
  const left = [...jobs];
  const work = async (): Promise<void> => {
    for (let job = left.shift(); job; job = left.shift()) results.push(await job());
  };
  await Promise.all(Array.from({ length: places }, work));
  return results;
}

const browser = await openBrowser();
const sites: Site[] = [];
try {
  const jobs: (() => Promise<Look>)[] = [];
  for (const target of ['customer', 'admin'] as const) {
    const site = await serve(target, folder);
    sites.push(site);
    jobs.push(() => firstPage(browser, site.address, target));
  }
  for (const target of ['customer-sample', 'admin-sample'] as const) {
    const site = await serve(target, folder);
    sites.push(site);
    for (const { width, height, phone } of widths) {
      for (const colorScheme of schemes) {
        for (const step of steps[target]) {
          if (step.only !== undefined && step.only !== width) continue;
          jobs.push(() => look(browser, site.address, step, target, { width, height, phone, colorScheme }));
        }
      }
    }
  }
  // more pages at once than the machine can carry would only make each of them late
  const looks = await pool(jobs, Math.min(12, availableParallelism() * 2));
  looks.sort((a, b) => a.name.localeCompare(b.name));
  writeFileSync(reportFile, JSON.stringify(looks, null, 1));
} finally {
  await browser.close();
  for (const site of sites) site.close();
}
