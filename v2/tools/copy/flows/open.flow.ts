import { chromium, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { copyUrl } from '../src/index.ts';

const url = copyUrl();
let browser: Browser;
beforeAll(async () => {
  browser = await chromium.launch();
});
afterAll(() => browser.close());

/** A new visitor, and everything that the browser complains about while they are there. */
async function visit(): Promise<{ page: Page; problems: string[] }> {
  const page = await browser.newPage({ locale: 'zh-CN' });
  const problems: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') problems.push(message.text());
  });
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('request', (request) => {
    if (new URL(request.url()).origin !== url) problems.push(`asks another server: ${request.url()}`);
  });
  return { page, problems };
}

test.each(['/', '/admin/'])('%s opens in a browser, with nothing in its console', async (path) => {
  const { page, problems } = await visit();
  const response = await page.goto(url + path, { waitUntil: 'networkidle' });
  expect(response?.status()).toBe(200);
  await page.locator('h1').waitFor();
  expect(problems).toEqual([]);
});

test('/api/v1/health opens in a browser and says that everything answers', async () => {
  const { page } = await visit();
  const response = await page.goto(`${url}/api/v1/health`);
  expect(await response?.json()).toEqual({ data: { up: true, database: true, redis: true } });
});

test('the panel takes this address for its own, and another one not', async () => {
  const send = async (origin: string): Promise<number> => {
    const headers = { cookie: 'a=b', origin };
    return (await fetch(`${url}/api/v1/health`, { method: 'POST', headers })).status;
  };
  // 405: it went past the guard against other websites, to an address that only answers GET
  expect(await send(url)).toBe(405);
  expect(await send('http://localhost:1')).toBe(403);
});
