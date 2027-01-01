import { readFileSync } from 'node:fs';

export interface BuiltFile {
  readonly name: string;
  readonly bytes: number;
  readonly gzip: number;
  readonly brotli: number;
}

/** What tools/build.ts writes about a build. */
export interface BuildReport {
  readonly target: string;
  /** The files of this package that were looked at for the build. */
  readonly modules: readonly string[];
  readonly files: readonly BuiltFile[];
  /** The files a browser loads to show the page that opens first. */
  readonly firstPage: readonly string[];
  /** What comes after it by itself and does not count for it: what first-page.ts excuses, with what only that needs. */
  readonly late: readonly string[];
  readonly parts: readonly Part[];
}

/** Code that is loaded when it is asked for: the start of the app, a page, or something that comes later. */
export interface Part {
  /** The file that it was made from, such as src/shell/account-menu.tsx. */
  readonly source: string;
  /** The files whose code asks for it. Nothing asks for the start of the app. */
  readonly askedBy: readonly string[];
  /** The files that a browser loads for it, with those that it imports. */
  readonly files: readonly string[];
}

/** Reads what tools/build.ts wrote. */
export function readReport(file: string): BuildReport {
  const report: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (!isReport(report)) throw new TypeError(`${file} is not the report of a build`);
  return report;
}

const isReport = (value: unknown): value is BuildReport =>
  typeof value === 'object' &&
  value !== null &&
  (['modules', 'files', 'firstPage', 'late', 'parts'] as const).every(
    (key) => key in value && Array.isArray(Reflect.get(value, key)),
  );
