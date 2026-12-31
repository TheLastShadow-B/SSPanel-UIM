import { expect, test } from 'vitest';
import { linksOf } from './mailbox.ts';

test('the links of a mail, each once and as a browser would open them', () => {
  const html = `<a href="https://panel.example.com/reset?a=1&amp;b=2">x</a> <a class=y href='https://example.com/'>y</a>
    <a href="mailto:help@example.com">z</a>`;
  const text = 'Open https://panel.example.com/reset?a=1&b=2. Or (http://localhost:20211/verify).';
  expect(linksOf(html, text)).toEqual([
    'https://panel.example.com/reset?a=1&b=2',
    'https://example.com/',
    'http://localhost:20211/verify',
  ]);
});
