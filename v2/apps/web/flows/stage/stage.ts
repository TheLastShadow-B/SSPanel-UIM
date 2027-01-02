import { randomBytes } from 'node:crypto';
import { stripVTControlCharacters } from 'node:util';
import type { Browser, Page } from 'playwright';
import { within } from '../../tools/limits.ts';
import { settle } from '../../tools/look.ts';
import { patienceMs } from '../../tools/steps.ts';
import { addAccount } from './accounts.ts';
import type { Flow, Size, Stage } from './flow.ts';
import { withChineseLetters } from './letters.ts';
import { Person } from './person.ts';
import { longestMs, panelName, type World } from './world.ts';

/** Everything on a page that a person reads or hears, but not what is typed into its fields. */
const readAll = `[
  document.title,
  document.body.innerText,
  ...['aria-label', 'title', 'placeholder', 'alt'].flatMap((name) =>
    [...document.querySelectorAll('[' + name + ']')].map((element) => element.getAttribute(name)),
  ),
].join('\\n')`;

/** What is on the page in letters of another language, once the names are taken out. */
function foreignWords(text: string, names: readonly string[]): string[] {
  let rest = text;
  for (const name of names) rest = rest.replaceAll(name, ' ');
  return [...new Set(rest.match(/\p{Script=Latin}{2,}/gu) ?? [])];
}

/** Does one flow in one window, and says what was wrong. */
export async function perform(
  chromium: Browser,
  world: World,
  { name, flow, size }: { readonly name: string; readonly flow: Flow; readonly size: Size },
  pictures: string,
): Promise<string[]> {
  const people: Person[] = [];
  const secrets = new Set<string>();
  // the key that leads to the messages is called that in every language
  const names = [panelName, 'alt+T'];
  const problems: string[] = [];
  const password = (): string => {
    // with a sign that an address writes in another way
    const made = `made-up & ${randomBytes(8).toString('hex')}`;
    secrets.add(made);
    return made;
  };
  const stage: Stage = {
    size,
    world,
    password,
    person: async () => {
      const person = await Person.arrive(chromium, world, size, secrets);
      people.push(person);
      return person;
    },
    account: async (more = {}) => {
      const account = await addAccount(world.database, password(), more);
      names.push(account.name, account.email, ...(more.banned ? [more.banned] : []));
      return account;
    },
    pass: async (minutes) => {
      world.pass(minutes * 60 * 1000);
      await Promise.all(people.map((person) => person.followClock()));
    },
    named: (...more) => {
      names.push(...more);
    },
    picture: async (page: Page, what: string) => {
      const words = foreignWords(await page.evaluate<string>(readAll), names);
      // a flow can have made the window wider or narrower
      const { width } = page.viewportSize() ?? size;
      if (words.length > 0) problems.push(`${what}: not Chinese: ${words.join(', ')}`);
      await withChineseLetters(page, async () => {
        for (const colorScheme of ['light', 'dark'] as const) {
          await page.emulateMedia({ colorScheme });
          await settle(page);
          await page.screenshot({ path: `${pictures}/${what}-${width}-${colorScheme}.png` });
        }
      });
      await page.emulateMedia({ colorScheme: null });
    },
  };
  await world.restore();
  try {
    // a flow that hangs must not take the time of the others
    await within(longestMs, flow.run(stage));
  } catch (error) {
    problems.push(`it stopped: ${sentence(error)}`);
    for (const [index, page] of people.flatMap(({ browser }) => browser.pages()).entries()) {
      const path = `${pictures}/failed-${name}-${size.width}-${index + 1}.png`;
      await page.screenshot({ path }).catch(() => null);
    }
  }
  for (const person of people) {
    const left = within(patienceMs, person.leave());
    problems.push(...(await left.catch((error: unknown) => [`its end: ${sentence(error)}`])));
  }
  return problems;
}

/** The first lines of an error, without the colours of a terminal. */
function sentence(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  const place = error instanceof Error ? /([\w-]+\.flow\.ts:\d+)/.exec(error.stack ?? '')?.[1] : undefined;
  const lines = stripVTControlCharacters(text)
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
  return `${place === undefined ? '' : `${place}: `}${lines.slice(0, 7).join(' ')}`;
}
