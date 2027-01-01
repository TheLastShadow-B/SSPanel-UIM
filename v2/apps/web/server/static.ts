import { readdir, readFile } from 'node:fs/promises';
import { extname, relative, resolve, sep } from 'node:path';
import { brotliCompressSync, gzipSync } from 'node:zlib';

export interface StaticSite {
  /** The folder that tools/build.ts wrote. */
  readonly directory: string;
  /** The address the app was built for, such as "/" or "/admin/". */
  readonly base: string;
  /** The panel's name, for the title of the page and for the app. It is asked for each page, because it can change. */
  readonly name: () => Promise<string>;
}

/** Everything comes from the panel itself, and nothing may be written into the page as code or style. */
export const contentSecurityPolicy = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self'",
  "font-src 'self'",
  "connect-src 'self'",
  "manifest-src 'self'",
  "form-action 'self'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join('; ');

const securityHeaders = {
  'Content-Security-Policy': contentSecurityPolicy,
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), geolocation=(), microphone=(), payment=(), usb=()',
  'Referrer-Policy': 'same-origin',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
};

const types: Readonly<Record<string, string>> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

type Content = Uint8Array<ArrayBuffer>;

interface File {
  readonly type: string;
  readonly cache: string;
  readonly plain: Content;
  readonly br?: Content | undefined;
  readonly gzip?: Content | undefined;
}

const escapeHtml = (text: string): string =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

function namedPage(page: Buffer, name: string): File {
  const safe = escapeHtml(name);
  const html = page
    .toString('utf8')
    // functions, because "$&" in a name would mean something in a replacement text
    .replace(/<title>[^<]*<\/title>/, () => `<title>${safe}</title>`)
    .replace(/(<meta name="panel-name" content=")[^"]*"/, (_all, start: string) => `${start}${safe}"`);
  const plain = Buffer.from(html);
  return {
    type: 'text/html; charset=utf-8',
    cache: 'no-store',
    plain,
    br: Buffer.from(brotliCompressSync(plain)),
    gzip: Buffer.from(gzipSync(plain)),
  };
}

/** The encodings the browser takes; one with q=0 is refused. */
function accepted(request: Request): ReadonlySet<string> {
  const entries = (request.headers.get('accept-encoding') ?? '').toLowerCase().split(',');
  return new Set(
    entries.flatMap((entry) => {
      const [name = '', ...parameters] = entry.split(';').map((part) => part.trim());
      return parameters.some((parameter) => /^q=0(?:\.0*)?$/.test(parameter)) ? [] : [name];
    }),
  );
}

/**
 * Serves one built app. All files are read once, at the start, so an address can never reach anything else on the disk.
 *
 * - A file under assets/ has a fingerprint in its name and is kept by the browser for a year.
 * - The page is never kept, so a new version is there at the next visit.
 * - An address whose last part has a dot is a file: unknown ones give 404. Every other address is a page of the app,
 *   which decides itself what to show. Addresses of pages therefore never have a dot in their last part.
 */
export async function createStaticHandler(site: StaticSite): Promise<(request: Request) => Promise<Response>> {
  const { base } = site;
  if (!/^\/(?:.*\/)?$/.test(base)) throw new Error('the base of a site starts and ends with "/"');
  const directory = resolve(site.directory);
  const read = new Map<string, Buffer<ArrayBuffer>>();
  const entries = await readdir(directory, { recursive: true, withFileTypes: true });
  await Promise.all(
    entries
      .filter((entry) => entry.isFile())
      .map(async (entry) => {
        const path = resolve(entry.parentPath, entry.name);
        read.set(relative(directory, path).split(sep).join('/'), await readFile(path));
      }),
  );
  const index = read.get('index.html');
  if (!index) throw new Error('the folder of the site has no index.html; build it first');
  // made again only when the name is another one
  let page: { readonly name: string; readonly file: File } | undefined;
  const pageNow = async (): Promise<File> => {
    const name = await site.name();
    if (page?.name !== name) page = { name, file: namedPage(index, name) };
    return page.file;
  };
  const files = new Map<string, File>();
  for (const [name, plain] of read) {
    const type = types[extname(name)];
    // compressed copies have no type of their own, and the page is served under every address but its own
    if (type === undefined || name === 'index.html') continue;
    files.set(base + name, {
      type,
      cache: name.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'public, max-age=3600',
      plain,
      br: read.get(`${name}.br`),
      gzip: read.get(`${name}.gz`),
    });
  }

  const refuse = (status: number, text: string, headers: Record<string, string> = {}): Response =>
    new Response(`${text}\n`, {
      status,
      headers: {
        ...securityHeaders,
        ...headers,
        'Cache-Control': 'no-store',
        'Content-Type': 'text/plain; charset=utf-8',
      },
    });

  return async (request) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return refuse(405, 'Method not allowed', { Allow: 'GET, HEAD' });
    }
    const { pathname } = new URL(request.url);
    const inside = pathname.startsWith(base) || `${pathname}/` === base;
    const isFile = /(?:\.|%2e)[^/]*$/i.test(pathname) || pathname.startsWith(`${base}assets/`);
    const file = files.get(pathname) ?? (inside && !isFile ? await pageNow() : undefined);
    if (!file) return refuse(404, 'Not found');
    const takes = accepted(request);
    const [encoding, body] =
      file.br && takes.has('br')
        ? (['br', file.br] as const)
        : file.gzip && takes.has('gzip')
          ? (['gzip', file.gzip] as const)
          : ([undefined, file.plain] as const);
    return new Response(request.method === 'HEAD' ? null : body, {
      headers: {
        ...securityHeaders,
        'Cache-Control': file.cache,
        'Content-Length': String(body.byteLength),
        'Content-Type': file.type,
        Vary: 'Accept-Encoding',
        ...(encoding ? { 'Content-Encoding': encoding } : {}),
      },
    });
  };
}
