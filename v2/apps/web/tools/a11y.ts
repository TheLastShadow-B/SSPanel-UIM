/**
 * Opens the built apps in Chromium and looks at them: node apps/web/tools/a11y.ts <folder of the builds> <report>
 *
 * Every sample page is looked at in two widths, light and dark, and again with each window and menu open. Reported are
 * violations of the accessibility rules, anything the browser writes to its console as a warning or an error (a
 * violation of the security policy among them), and requests to other servers. Pictures go to screens/.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { AxeBuilder } from '@axe-core/playwright';
import type { Page, Request } from 'playwright';
import { excusedAddresses, isExcused } from './first-page.ts';
import { sayWhereWhenStopped } from './limits.ts';
import { look, lookAtAll, openScenes, showWholePage, visit, whileStill, type Look } from './look.ts';
import { openBrowser, serve } from './open.ts';
import { readReport, type Part } from './report.ts';
import type { Step } from './steps.ts';

sayWhereWhenStopped();
const [folder, reportFile] = process.argv.slice(2);
if (!folder || !reportFile) throw new Error('usage: a11y.ts <folder of the builds> <report>');
const screens = resolve(dirname(reportFile), 'screens');
rmSync(screens, { recursive: true, force: true });
mkdirSync(screens, { recursive: true });

const rules = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

/**
 * What the rules find. They run in the page itself. Without "legacy mode" they would open a second page for each look,
 * which is for frames of other addresses; here such a frame is a fault already. With both settings it finds the same
 * and takes half the time.
 */
async function violations(page: Page, step?: Step): Promise<string[]> {
  const axe = new AxeBuilder({ page })
    .options({ resultTypes: ['violations'] })
    .withTags(rules)
    .setLegacyMode();
  if (step?.popUp) axe.disableRules('region');
  const { violations: found } = await whileStill(page, () => axe.analyze());
  return found.flatMap(({ id, help, nodes }) =>
    nodes.map(({ target, failureSummary = '' }) => {
      const why = failureSummary.split('\n')[1]?.trim() ?? '';
      return `${id}: ${help}, at ${target.join(' ')} ${why}`;
    }),
  );
}

/**
 * Waits until the page has nothing under way and nothing left to do. What it asks for after that, somebody caused.
 *
 * It waits for about 0.7 seconds of silence. A page that pauses for longer than that, and then asks for more by itself,
 * is not found out here.
 */
async function comesToRest(page: Page, asked: readonly unknown[]): Promise<void> {
  for (let before = -1; before !== asked.length;) {
    before = asked.length;
    await page.waitForLoadState('networkidle');
    // what has arrived last may ask for more once it has run
    await page.evaluate('new Promise((done) => requestIdleCallback(() => setTimeout(done, 100)))');
    await page.waitForLoadState('networkidle');
  }
}

const kilobytes = (bytes: number): string => `${(bytes / 1000).toFixed(1)} KB`;

/**
 * Opens the first page of an app as it will be delivered, with nobody doing anything. Everything that it asks for until
 * it comes to rest counts, and has to be what the build counted: the limit for the size holds for the whole page then,
 * not for its heading.
 */
async function firstPage(page: Page, problems: string[], address: string, target: 'customer' | 'admin'): Promise<void> {
  const asked: Request[] = [];
  page.on('request', (request) => asked.push(request));
  await page.goto(address);
  await page.locator('h1').waitFor();
  await comesToRest(page, asked);
  problems.push(...(await violations(page)));

  const { firstPage: counted, parts, files } = readReport(resolve(folder ?? '', `${target}.json`));
  const { origin } = new URL(address);
  const loaded = new Set<string>();
  const sizes = new Map(files.map(({ name, bytes }) => [`/${name}`, bytes]));
  for (const request of asked) {
    const url = request.url();
    const isOwn = url.startsWith(address);
    const path = url.slice(isOwn ? address.length - 1 : origin.length);
    if (url.startsWith(`${origin}/`) && path in excusedAddresses) {
      const body = await (await request.response())?.body();
      if (body) sizes.set(path, body.length);
    } else if (isOwn) loaded.add(path.slice(1) || 'index.html');
    else problems.push(`asks outside its own address: ${url}`);
  }
  // not every browser asks for the icon, so its size comes from the build then
  for (const [path, { atMost }] of Object.entries(excusedAddresses)) {
    const size = sizes.get(path);
    if (size === undefined) problems.push(`${path} is excused, and there is no such thing`);
    else if (size > atMost) problems.push(`${path} has ${kilobytes(size)}; at most ${kilobytes(atMost)}`);
  }
  const isOf = ({ files: [first = ''] }: Part): boolean => loaded.has(first);
  const late = parts.filter((part) => isOf(part) && isExcused(part));
  const needed = new Set(parts.filter((part) => isOf(part) && !late.includes(part)).flatMap((part) => part.files));
  for (const name of late.flatMap((part) => part.files)) if (!needed.has(name)) loaded.delete(name);

  const missing = [...loaded].filter((name) => !counted.includes(name));
  const unused = counted.filter((name) => !loaded.has(name));
  const size = files.filter(({ name }) => loaded.has(name)).reduce((sum, { gzip }) => sum + gzip, 0);
  if (missing.length > 0) {
    const names = missing.sort().join(', ');
    problems.push(`the first page is ${kilobytes(size)} with gzip, and the build did not count ${names}`);
  }
  if (unused.length > 0)
    problems.push(`the build counted for the first page what it does not load: ${unused.join(', ')}`);
}

const browser = await openBrowser();
const { scenes, close } = await openScenes(folder);
const apps = await Promise.all(
  (['customer', 'admin'] as const).map(async (target) => ({ target, site: await serve(target, folder) })),
);
try {
  const looks = await lookAtAll(
    [
      ...apps.map(
        ({ target, site: { address } }) =>
          (): Promise<Look> =>
            visit(browser, { name: `${target}-first-page`, address }, {}, (page, problems) =>
              firstPage(page, problems, address, target),
            ),
      ),
      ...scenes.map((scene) => () => {
        const { name, step, device } = scene;
        const judge = async (page: Page): Promise<string[]> => {
          const found = await violations(page, step);
          if (step.picture) {
            if (step.act === undefined && step.picture !== 'window') await showWholePage(page, device);
            await page.screenshot({ path: resolve(screens, `${name}.png`) });
          }
          return found;
        };
        return look(browser, scene, judge, { failed: resolve(screens, `failed-${name}.png`) });
      }),
    ],
    8,
  );
  looks.sort((a, b) => a.name.localeCompare(b.name));
  writeFileSync(reportFile, JSON.stringify(looks, null, 1));
} finally {
  await browser.close();
  close();
  for (const { site } of apps) site.close();
}
