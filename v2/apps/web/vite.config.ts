import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import babel from '@rolldown/plugin-babel';
import tailwindcss from '@tailwindcss/vite';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import type { InlineConfig, Plugin } from 'vite';

/**
 * The two apps, and for each the pages that show every component with made-up data. The last one is the customers' app
 * with a page more, for the flows. Each is built by itself.
 */
export const targets = ['customer', 'admin', 'customer-sample', 'admin-sample', 'customer-example'] as const;
export type Target = (typeof targets)[number];

const web = import.meta.dirname;

/** Where each target starts, the address it is served under, and the page that opens first. */
export const places: Readonly<Record<Target, { root: string; base: string; firstPage: string }>> = {
  customer: { root: 'src/customer', base: '/', firstPage: 'src/customer/pages/home.tsx' },
  admin: { root: 'src/admin', base: '/admin/', firstPage: 'src/admin/pages/today.tsx' },
  'customer-sample': { root: 'sample/customer', base: '/', firstPage: 'src/customer/pages/home.tsx' },
  'admin-sample': { root: 'sample/admin', base: '/admin/', firstPage: 'src/admin/pages/today.tsx' },
  'customer-example': { root: 'flows/app', base: '/', firstPage: 'src/customer/pages/home.tsx' },
};

/**
 * Sonner writes its styles into the page as an inline style, which the security policy forbids. src/theme.css takes
 * them from Sonner's own stylesheet instead, so the call goes. The build stops if a new version does it differently.
 */
const sonnerWithoutInlineStyle: Plugin = {
  name: 'sonner-without-inline-style',
  enforce: 'pre',
  transform: {
    filter: { id: /\/sonner\/dist\/index\.mjs$/ },
    handler(code) {
      const parts = code.split(/^__insertCSS\(".*"\);?$/m);
      if (parts.length !== 2) this.error('sonner no longer inserts its styles with one call; look at it again');
      return { code: parts.join(''), map: null };
    },
  },
};

/**
 * The letters are asked for together with the styles, not after them, so that text rarely changes its shape while the
 * page opens. Their licence travels with them.
 */
const font = (base: string): Plugin => ({
  name: 'font',
  generateBundle() {
    const source = readFileSync(resolve(web, 'node_modules/@fontsource-variable/geist/LICENSE'), 'utf8');
    this.emitFile({ type: 'asset', fileName: 'licenses/geist.txt', source });
  },
  transformIndexHtml: {
    order: 'post',
    handler(_html, { bundle = {} }) {
      const files = Object.keys(bundle).filter((name) => /\/geist-[^/]*\.woff2$/.test(name));
      if (files.length !== 1) throw new Error(`one file of Geist was expected in the build, not ${files.length}`);
      return files.map((name) => ({
        tag: 'link',
        attrs: { rel: 'preload', as: 'font', type: 'font/woff2', crossorigin: '', href: base + name },
        injectTo: 'head',
      }));
    },
  },
});

export function settings(target: Target, outDir: string, plugins: readonly Plugin[] = []): InlineConfig {
  const { root, base } = places[target];
  return {
    configFile: false,
    root: resolve(web, root),
    base,
    publicDir: resolve(web, 'public'),
    logLevel: 'warn',
    plugins: [
      sonnerWithoutInlineStyle,
      react(),
      babel({ presets: [reactCompilerPreset()] }),
      tailwindcss(),
      font(base),
      ...plugins,
    ],
    build: {
      outDir,
      emptyOutDir: true,
      // an inlined file would be a data: address, which the security policy forbids
      assetsInlineLimit: 0,
      modulePreload: { polyfill: false },
      reportCompressedSize: false,
    },
  };
}
