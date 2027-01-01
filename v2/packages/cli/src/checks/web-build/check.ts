import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { exec } from '../../lib/exec.ts';
import { array, number, object, parseJson, string } from '../../lib/json.ts';
import { out } from '../../lib/paths.ts';
import type { Check } from '../../runner/check.ts';
import { outsideAddresses } from './outside.ts';

const folder = resolve(out, 'web');
const targets = ['customer', 'admin', 'customer-sample', 'admin-sample'];
/** What a customer may have to download before the first page is there, compressed. */
const limit = 200_000;
/** What may come after it by itself: the account menu and the window that asks for the password, together. */
const lateLimit = 75_000;

/** What one app must not contain. A customer never downloads the operator's code, and nobody the sample pages. */
const foreign: Readonly<Record<string, RegExp>> = {
  customer: /^(?:src\/admin|sample|server|tools)\//,
  admin: /^(?:src\/customer|sample|server|tools)\//,
  'customer-sample': /^(?:src\/admin|sample\/admin)\//,
  'admin-sample': /^(?:src\/customer|sample\/customer)\//,
};

const kilobytes = (bytes: number): string => `${(bytes / 1000).toFixed(1)} KB`;

interface File {
  readonly name: string;
  readonly bytes: number;
  readonly gzip: number;
  readonly brotli: number;
}

function readReport(target: string): { modules: string[]; files: File[]; firstPage: string[]; late: string[] } {
  const report = object(parseJson(readFileSync(`${resolve(folder, target)}.json`, 'utf8')), 'the report of a build');
  return {
    modules: array(report['modules'], 'modules').map((name) => string(name, 'a module')),
    firstPage: array(report['firstPage'], 'firstPage').map((name) => string(name, 'a file')),
    late: array(report['late'], 'late').map((name) => string(name, 'a file')),
    files: array(report['files'], 'files').map((entry) => {
      const file = object(entry, 'a file');
      return {
        name: string(file['name'], 'name'),
        bytes: number(file['bytes'], 'bytes'),
        gzip: number(file['gzip'], 'gzip'),
        brotli: number(file['brotli'], 'brotli'),
      };
    }),
  };
}

const check: Check = {
  name: 'web-build',
  goal: "both web apps build, stay small, never hold each other's code, and load nothing from elsewhere",
  needs: [],
  heavy: true,
  async run() {
    rmSync(folder, { recursive: true, force: true });
    mkdirSync(folder, { recursive: true });
    const differences: string[] = [];
    const detail: string[] = [];
    let passed = 0;
    let total = 0;
    const judge = (problems: readonly string[]): void => {
      total++;
      if (problems.length === 0) passed++;
      else differences.push(...problems);
    };
    const builds = await Promise.all(
      targets.map((target) => exec('node', ['apps/web/tools/build.ts', target, resolve(folder, target)])),
    );
    let first = '';
    const counts: string[] = [];
    for (const [index, target] of targets.entries()) {
      const { code = 1, output = '' } = builds[index] ?? {};
      judge(code === 0 ? [] : [`${target} does not build: ${output.trim().slice(0, 1500)}`]);
      if (code !== 0) continue;
      const { modules, files, firstPage, late } = readReport(target);

      const wrong = modules.filter((name) => foreign[target]?.test(name));
      judge(
        modules.length === 0
          ? [`${target}: the build names no files of its own`]
          : wrong.map((name) => `${target} contains ${name}`),
      );

      for (const { name } of files) {
        // the licence of the font names its authors' addresses; it is there to be read, and nothing loads it
        if (!/\.(?:css|html|js|json|svg|txt|webmanifest)$/.test(name) || name.startsWith('licenses/')) continue;
        const hosts = outsideAddresses(readFileSync(resolve(folder, target, name), 'utf8'));
        judge(hosts.map((host) => `${target}/${name} names another server: ${host}`));
      }

      const sum = (kind: 'gzip' | 'brotli', of: readonly File[]): number =>
        of.reduce((bytes, file) => bytes + file[kind], 0);
      const opening = files.filter(({ name }) => firstPage.includes(name));
      const size = sum('gzip', opening);
      detail.push(
        `${target}: first page ${kilobytes(size)} gzip, ${kilobytes(sum('brotli', opening))} brotli; ` +
          `all files ${kilobytes(sum('gzip', files))} gzip`,
        ...files
          .toSorted((a, b) => b.gzip - a.gzip)
          .map((file) => {
            const mark = firstPage.includes(file.name) ? '*' : late.includes(file.name) ? '+' : ' ';
            return `  ${mark} ${kilobytes(file.gzip).padStart(9)} gzip ${kilobytes(file.bytes).padStart(9)}  ${file.name}`;
          }),
        '',
      );
      if (target === 'customer') {
        first = `the customers' first page is ${kilobytes(size)} (gzip) of ${kilobytes(limit)}`;
        judge(
          size > limit
            ? [`the customers' first page is ${kilobytes(size)} compressed; at most ${kilobytes(limit)}`]
            : [],
        );
        const after = sum(
          'gzip',
          files.filter(({ name }) => late.includes(name)),
        );
        const what = `the menu and the window that come after it by themselves are ${kilobytes(after)} (gzip)`;
        counts.push(`${what} of ${kilobytes(lateLimit)}`);
        judge(
          late.length === 0
            ? ['nothing comes after the first page by itself, although tools/first-page.ts says so']
            : after > lateLimit
              ? [`${what}; at most ${kilobytes(lateLimit)}`]
              : [],
        );
      }
    }
    return {
      passed,
      total,
      differences,
      counts,
      ...(first ? { note: first } : {}),
      detail: ['* is loaded for the first page, + after it by itself', ...detail].join('\n'),
    };
  },
};
export default check;
