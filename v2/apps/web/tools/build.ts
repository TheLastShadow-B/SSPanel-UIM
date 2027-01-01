/**
 * Builds one app: node apps/web/tools/build.ts <target> <folder>
 *
 * Next to each file that is worth it lies a compressed copy (.br, .gz) for the server. <folder>.json says what went in
 * and how large the result is.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { build, type Plugin } from 'vite';
import { places, settings, targets } from '../vite.config.ts';
import { isExcused } from './first-page.ts';
import type { BuildReport, BuiltFile, Part } from './report.ts';

const web = resolve(import.meta.dirname, '..');
const [name, folder] = process.argv.slice(2);
const target = targets.find((known) => known === name);
if (!target || !folder) throw new Error(`usage: build.ts <${targets.join('|')}> <folder>`);
const outDir = resolve(folder);

const modules: string[] = [];
const firstPage = new Set<string>(['index.html']);
const parts: Part[] = [];

/** A file of this package, by its place in it. */
const placeOf = (id: string): string => relative(web, id.split('?')[0] ?? id);

const watch: Plugin = {
  name: 'what-went-in',
  generateBundle(_options, bundle) {
    // every module that was looked at, even if nothing of it is left in the result
    for (const id of this.getModuleIds()) {
      const path = placeOf(id);
      if (!path.startsWith('..') && !id.startsWith('\0')) modules.push(path);
    }
    const add = (file: string, to: Set<string>): void => {
      const chunk = bundle[file];
      if (to.has(file) || chunk?.type !== 'chunk') return;
      to.add(file);
      for (const style of chunk.viteMetadata?.importedCss ?? []) to.add(style);
      for (const other of chunk.imports) add(other, to);
    };
    const start = resolve(web, places[target].firstPage);
    for (const chunk of Object.values(bundle)) {
      if (chunk.type === 'chunk' && (chunk.isEntry || chunk.moduleIds.includes(start))) add(chunk.fileName, firstPage);
      if (chunk.type === 'chunk' && chunk.facadeModuleId !== null) {
        const own = new Set<string>();
        add(chunk.fileName, own);
        const askedBy = this.getModuleInfo(chunk.facadeModuleId)?.dynamicImporters ?? [];
        parts.push({ source: placeOf(chunk.facadeModuleId), askedBy: askedBy.map(placeOf), files: [...own] });
      }
      // the page asks for the font at once
      if (chunk.fileName.endsWith('.woff2')) firstPage.add(chunk.fileName);
    }
  },
};

await build(settings(target, outDir, [watch]));

const compressible = /\.(?:css|html|js|svg|json|txt)$/;
const files = readdirSync(outDir, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry): BuiltFile => {
    const path = resolve(entry.parentPath, entry.name);
    const content = readFileSync(path);
    const result = { name: relative(outDir, path), bytes: content.length };
    if (!compressible.test(path)) return { ...result, gzip: content.length, brotli: content.length };
    const gzip = gzipSync(content, { level: 9 });
    const brotli = brotliCompressSync(content, { params: { [constants.BROTLI_PARAM_SIZE_HINT]: content.length } });
    writeFileSync(`${path}.gz`, gzip);
    writeFileSync(`${path}.br`, brotli);
    return { ...result, gzip: gzip.length, brotli: brotli.length };
  });

const late = new Set(parts.filter(isExcused).flatMap((part) => part.files)).difference(firstPage);
const report: BuildReport = {
  target,
  modules: modules.sort(),
  files,
  firstPage: [...firstPage].sort(),
  late: [...late].sort(),
  parts,
};
writeFileSync(`${outDir}.json`, JSON.stringify(report, null, 1));
