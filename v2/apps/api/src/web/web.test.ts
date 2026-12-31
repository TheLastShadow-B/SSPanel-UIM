import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, expect, test } from 'vitest';
import { health } from '../features/health/index.ts';
import { testApp } from '../testing/harness.ts';
import { createWeb } from './web.ts';

const folder = mkdtempSync(join(tmpdir(), 'panel-web-'));
afterAll(() => {
  rmSync(folder, { recursive: true, force: true });
});
for (const name of ['customer', 'admin']) {
  mkdirSync(join(folder, name, 'assets'), { recursive: true });
  writeFileSync(join(folder, name, 'index.html'), `<title>x</title><p>the page of ${name}</p>`);
  writeFileSync(join(folder, name, 'assets', `${name}-1a2b.js`), `'${name}'`);
}

const { app, logged } = testApp({ features: [health], web: await createWeb(folder) });
const ask = async (path: string, init?: RequestInit): Promise<[number, string]> => {
  const response = await app.request(path, init);
  return [response.status, await response.text()];
};

test('customers get their app under / and the operator theirs under /admin/', async () => {
  for (const path of ['/', '/billing', '/administration']) {
    expect(await ask(path)).toEqual([200, expect.stringContaining('the page of customer')]);
  }
  for (const path of ['/admin', '/admin/', '/admin/nodes?q=hk']) {
    expect(await ask(path)).toEqual([200, expect.stringContaining('the page of admin')]);
  }
  expect(await ask('/assets/customer-1a2b.js')).toEqual([200, `'customer'`]);
  expect(await ask('/admin/assets/admin-1a2b.js')).toEqual([200, `'admin'`]);
  expect((await ask('/assets/admin-1a2b.js'))[0]).toBe(404);
  expect((await app.request('/')).headers.get('content-security-policy')).toContain("default-src 'none'");
});

test('a page is only read', async () => {
  const head = await app.request('/', { method: 'HEAD' });
  expect([head.status, head.body]).toEqual([200, null]);
  expect(Number(head.headers.get('content-length'))).toBeGreaterThan(0);
  expect((await ask('/', { method: 'POST' }))[0]).toBe(405);
});

test('an address of the API or of programs is never answered with a page', async () => {
  expect((await ask('/api/v1/health'))[0]).toBe(200);
  for (const path of ['/api', '/api/v1/nothing', '/mod_mu/users', '/sub/abc', '/payment/notify/x', '/callback/x']) {
    const response = await app.request(path);
    expect([path, response.status, response.headers.get('content-type')]).toEqual([
      path,
      404,
      'application/problem+json',
    ]);
  }
});

test('the log says which app it was, and not which address', async () => {
  await ask('/reset/a-secret-token');
  await ask('/admin/customers');
  expect(logged()).toContain('"route":"/*","status":200');
  expect(logged()).toContain('"route":"/admin/*","status":200');
  expect(logged()).not.toContain('a-secret-token');
});

test('without the folder the API works alone', async () => {
  const alone = testApp({ features: [health] }).app;
  expect((await alone.request('/api/v1/health')).status).toBe(200);
  expect((await alone.request('/')).status).toBe(404);
});

test('a folder that holds no apps is refused', async () => {
  await expect(createWeb(join(folder, 'customer'))).rejects.toThrow('customer/index.html cannot be read');
});
