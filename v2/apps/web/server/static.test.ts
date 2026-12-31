import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createStaticHandler } from './static.ts';

const folder = mkdtempSync(join(tmpdir(), 'panel-static-'));
const site = join(folder, 'site');
const script = 'console.log("hello")';
let customer: (request: Request) => Response;
let admin: (request: Request) => Response;

const get = (handler: (request: Request) => Response, path: string, headers: Record<string, string> = {}): Response =>
  handler(new Request(`https://panel.example.com${path}`, { headers }));

beforeAll(async () => {
  mkdirSync(join(site, 'assets'), { recursive: true });
  writeFileSync(join(folder, 'secret.txt'), 'secret');
  writeFileSync(
    join(site, 'index.html'),
    '<html><head><meta name="panel-name" content="Panel" /><title>Panel</title></head></html>',
  );
  writeFileSync(join(site, 'icon.svg'), '<svg/>');
  writeFileSync(join(site, 'assets/main-a1b2.js'), script);
  writeFileSync(join(site, 'assets/main-a1b2.js.gz'), gzipSync(script));
  customer = await createStaticHandler({ directory: site, base: '/', name: 'Shop & <Friends> $& "1"' });
  admin = await createStaticHandler({ directory: site, base: '/admin/', name: 'Panel' });
});
afterAll(() => {
  rmSync(folder, { recursive: true, force: true });
});

describe('the static handler', () => {
  it('keeps files with a fingerprint for a year', async () => {
    const response = get(customer, '/assets/main-a1b2.js');
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(response.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
    expect(await response.text()).toBe(script);
  });

  it('sends the compressed copy only to a browser that takes it', async () => {
    const zipped = get(customer, '/assets/main-a1b2.js', { 'accept-encoding': 'gzip, deflate' });
    expect(zipped.headers.get('content-encoding')).toBe('gzip');
    expect(gunzipSync(await zipped.bytes()).toString()).toBe(script);
    const refused = get(customer, '/assets/main-a1b2.js', { 'accept-encoding': 'gzip;q=0' });
    expect(refused.headers.get('content-encoding')).toBeNull();
    expect(refused.headers.get('vary')).toBe('Accept-Encoding');
  });

  it.each(['/', '/billing', '/billing/plans', '/index.htm/x'])('gives the page for %s and never keeps it', (path) => {
    const response = get(customer, path);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('writes the name into the page as text', async () => {
    const text = await get(customer, '/').text();
    expect(text).toContain('<title>Shop &amp; &lt;Friends&gt; $&amp; &quot;1&quot;</title>');
    expect(text).toContain('content="Shop &amp; &lt;Friends&gt; $&amp; &quot;1&quot;"');
  });

  it.each([
    '/robots.txt',
    '/assets/old-0000.js',
    '/assets/nothing',
    '/assets/main-a1b2.js.gz',
    '/index.html',
    '/%2e%2e/secret.txt',
    '/..%2fsecret.txt',
    '/assets/..%2f..%2fsecret.txt',
  ])('gives 404 for %s', async (path) => {
    const response = get(customer, path);
    expect(response.status).toBe(404);
    expect(await response.text()).toBe('Not found\n');
  });

  it('answers only below its own address', () => {
    expect(get(admin, '/admin').status).toBe(200);
    expect(get(admin, '/admin/nodes').status).toBe(200);
    expect(get(admin, '/admin/icon.svg').status).toBe(200);
    expect(get(admin, '/').status).toBe(404);
    expect(get(admin, '/administrator').status).toBe(404);
    expect(get(admin, '/icon.svg').status).toBe(404);
  });

  it('sends the security headers with every answer', () => {
    for (const path of ['/', '/icon.svg', '/missing.js']) {
      const { headers } = get(customer, path);
      const policy = headers.get('content-security-policy') ?? '';
      expect(policy).toContain("default-src 'none'");
      expect(policy).toContain("script-src 'self'");
      expect(policy).not.toMatch(/unsafe|\*|https?:|data:|blob:/);
      expect(headers.get('x-content-type-options')).toBe('nosniff');
      expect(headers.get('x-frame-options')).toBe('DENY');
    }
  });

  it('only reads', async () => {
    const response = customer(new Request('https://panel.example.com/', { method: 'POST' }));
    expect(response.status).toBe(405);
    expect(response.headers.get('allow')).toBe('GET, HEAD');
    const head = customer(new Request('https://panel.example.com/', { method: 'HEAD' }));
    expect(head.status).toBe(200);
    expect(await head.text()).toBe('');
  });
});
