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
import type { Browser, Page } from 'playwright';
import { look, lookAtAll, openScenes, showWholePage, watch, type Look } from './look.ts';
import { openBrowser, serve } from './open.ts';
import { readFirstPage } from './report.ts';
import type { Step } from './steps.ts';

const [folder, reportFile] = process.argv.slice(2);
if (!folder || !reportFile) throw new Error('usage: a11y.ts <folder of the builds> <report>');
const screens = resolve(dirname(reportFile), 'screens');
rmSync(screens, { recursive: true, force: true });
mkdirSync(screens, { recursive: true });

const rules = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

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

const browser = await openBrowser();
const { scenes, close } = await openScenes(folder);
const apps = await Promise.all(
  (['customer', 'admin'] as const).map(async (target) => ({ target, site: await serve(target, folder) })),
);
try {
  const looks = await lookAtAll(
    [
      ...apps.map(
        ({ target, site }) =>
          () =>
            firstPage(browser, site.address, target),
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
