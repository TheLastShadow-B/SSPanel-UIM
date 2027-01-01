/**
 * Measures the built apps against Design.md in Chromium: node apps/web/tools/design.ts <folder of the builds> <report> [part of a name]
 *
 * Every sample page that has a picture is opened in two widths, light and dark, with each window and menu open. What
 * is permitted stands in design-spec.ts, and how it is measured in measure.ts.
 */
import { writeFileSync } from 'node:fs';
import type { Page } from 'playwright';
import { spec } from './design-spec.ts';
import { sayWhereWhenStopped } from './limits.ts';
import { look, lookAtAll, openScenes, type Scene, showWholePage } from './look.ts';
import { controlsNow, measure, outOfReach, partInColour, strokes, type Fault } from './measure.ts';
import { openBrowser } from './open.ts';

sayWhereWhenStopped();
const [folder, reportFile, only = ''] = process.argv.slice(2);
if (!folder || !reportFile) throw new Error('usage: design.ts <folder of the builds> <report> [part of a name]');

const inWords = ({ element, property, value }: Fault): string => `${element}: ${property}: ${value}`;

/** Moves the pointer over the whole page. What comes up only then is out of reach for everybody else. */
async function onlyForPointers(page: Page, { width, height }: Scene['device']): Promise<string[]> {
  await page.evaluate(controlsNow, { onlyNew: false });
  const appeared = new Set<string>();
  for (let y = 30; y < height; y += 60) {
    for (let x = 60; x < width; x += 120) {
      await page.mouse.move(x, y);
      for (const name of await page.evaluate(controlsNow, { onlyNew: true })) appeared.add(name);
    }
  }
  return [...appeared].map((name) => `"${name}": reach: there only while a pointer is near`);
}

/** The pictures are judged in a page that belongs to nobody, whose rules do not forbid it. */
async function colourOf(page: Page): Promise<number> {
  const picture = (await page.screenshot()).toString('base64');
  const blank = await page.context().newPage();
  const part = await blank.evaluate(partInColour, picture);
  await blank.close();
  return part;
}

const browser = await openBrowser();
const { scenes, close } = await openScenes(folder, ({ picture }) => picture !== undefined);
try {
  const shares: string[] = [];
  const looks = await lookAtAll(
    scenes
      .filter(({ name }) => name.includes(only))
      .map((scene) => () => {
        const { name, step, device } = scene;
        const judge = async (page: Page): Promise<string[]> => {
          const problems: string[] = [];
          if (step.main) {
            const part = await colourOf(page);
            shares.push(`${name}: ${(part * 100).toFixed(1)} % in colour`);
            if (part > spec.inColour)
              problems.push(`the page: in colour: ${(part * 100).toFixed(1)} %, more than ${spec.inColour * 100} %`);
          }
          if (step.act === undefined && step.picture !== 'window') await showWholePage(page, device);
          const { width, colorScheme: scheme, phone } = device;
          const faults = await page.evaluate(measure, { spec, scheme, width, main: step.main === true });
          // the icons and the controls are the same in the dark
          if (scheme === 'light') {
            faults.push(...(await page.evaluate(strokes, spec.icon)));
            if (step.main && !phone) problems.push(...(await onlyForPointers(page, device)));
            faults.push(...(await page.evaluate(outOfReach, { hovers: !phone })));
          }
          return [...problems, ...faults.map(inWords)];
        };
        return look(browser, scene, judge, { calm: true });
      }),
    5,
  );
  looks.sort((a, b) => a.name.localeCompare(b.name));
  writeFileSync(reportFile, JSON.stringify({ looks, notes: [...new Set(shares)].sort() }, null, 1));
} finally {
  await browser.close();
  close();
}
