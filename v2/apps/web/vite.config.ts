import { resolve } from 'node:path';
import babel from '@rolldown/plugin-babel';
import tailwindcss from '@tailwindcss/vite';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import type { InlineConfig, Plugin } from 'vite';

/** The two apps, and for each the pages that show every component with made-up data. Each is built by itself. */
export const targets = ['customer', 'admin', 'customer-sample', 'admin-sample'] as const;
export type Target = (typeof targets)[number];

const web = import.meta.dirname;

/** Where each target starts, the address it is served under, and the page that opens first. */
export const places: Readonly<Record<Target, { root: string; base: string; firstPage: string }>> = {
  customer: { root: 'src/customer', base: '/', firstPage: 'src/customer/pages/home.tsx' },
  admin: { root: 'src/admin', base: '/admin/', firstPage: 'src/admin/pages/today.tsx' },
  'customer-sample': { root: 'sample/customer', base: '/', firstPage: 'src/customer/pages/home.tsx' },
  'admin-sample': { root: 'sample/admin', base: '/admin/', firstPage: 'src/admin/pages/today.tsx' },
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
