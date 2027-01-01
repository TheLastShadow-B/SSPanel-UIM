import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Page } from 'playwright';

interface Part {
  readonly file: URL;
  /** Which letters are in it, as CSS writes them: "U+4e00-4e03, U+4e07". */
  readonly range: string;
}

/** The font comes in about a hundred files, each with some of the letters. */
function readParts(): Part[] {
  const css = new URL(import.meta.resolve('@fontsource-variable/noto-sans-sc/wght.css'));
  const parts = readFileSync(fileURLToPath(css), 'utf8').matchAll(/url\(([^)]+)\)[^}]*unicode-range:\s*([^;}]+)/g);
  return [...parts].map(([, file = '', range = '']) => ({ file: new URL(file, css), range }));
}
let parts: readonly Part[] | undefined;

function holds({ range }: Part, letters: ReadonlySet<number>): boolean {
  const spans = range.split(',').map((span) => span.trim().slice(2).split('-'));
  return spans.some(([from = '', to = from]) => {
    const [first, last] = [Number.parseInt(from, 16), Number.parseInt(to, 16)];
    return [...letters].some((letter) => letter >= first && letter <= last);
  });
}

/** What is written on the page, and in its fields. */
const written = `document.body.innerText + [...document.querySelectorAll('input, textarea')].map(({ value }) => value)`;
const family = 'Letters for pictures';

/**
 * Gives the page Chinese letters in every weight while `work` takes a picture of it. They go in as data, because the
 * page may not load them from anywhere, and out again, so that everything else sees the page as it is delivered.
 */
export async function withChineseLetters(page: Page, work: () => Promise<void>): Promise<void> {
  parts ??= readParts();
  const text = await page.evaluate<string>(written);
  const all = Array.from(text, (letter) => letter.codePointAt(0) ?? 0);
  const letters = new Set(all.filter((letter) => letter > 0x2000));
  const needed = parts
    .filter((part) => holds(part, letters))
    .map(({ file, range }) => ({ range, data: readFileSync(fileURLToPath(file)).toString('base64') }));
  if (letters.size > 0 && needed.length === 0) throw new Error('the font for the pictures has none of these letters');
  await page.evaluate(`Promise.all(${JSON.stringify(needed)}.map(({ range, data }) => {
    const font = new FontFace(${JSON.stringify(family)}, Uint8Array.fromBase64(data).buffer, {
      weight: '100 900',
      unicodeRange: range,
    });
    document.fonts.add(font);
    return font.load();
  })).then(() => {
    const { style } = document.documentElement;
    style.setProperty('--font-sans', "'Geist', '${family}', sans-serif");
  })`);
  try {
    await work();
  } finally {
    await page.evaluate(`(() => {
      document.documentElement.style.removeProperty('--font-sans');
      for (const font of [...document.fonts]) if (font.family.includes(${JSON.stringify(family)})) document.fonts.delete(font);
    })()`);
  }
}
