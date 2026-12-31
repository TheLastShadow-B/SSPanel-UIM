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
}

/** The files of the first page, out of a report that tools/build.ts wrote. */
export function readFirstPage(file: string): string[] {
  const report: unknown = JSON.parse(readFileSync(file, 'utf8'));
  const files = typeof report === 'object' && report !== null && 'firstPage' in report ? report.firstPage : null;
  if (!Array.isArray(files)) throw new TypeError(`${file} is not the report of a build`);
  return files.map(String).sort();
}
