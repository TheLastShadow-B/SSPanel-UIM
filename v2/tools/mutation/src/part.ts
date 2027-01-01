import { existsSync, globSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { v2 } from '../../../packages/cli/src/lib/paths.ts';

/** A piece of the code that is tried as a whole. It registers itself by being the default export of parts/<name>/part.ts. */
export interface Part {
  /** The files that are changed: patterns relative to v2. One that begins with "!" leaves files out. Tests are never changed. */
  readonly code: readonly string[];
  /** The tests that have to notice, as patterns relative to v2. */
  readonly tests: readonly string[];
  /** A check of `panel check` that is run for every change that the tests did not notice. */
  readonly secondCheck?: { readonly name: string; readonly args?: readonly string[] };
}

const folder = resolve(import.meta.dirname, '../parts');

export const partNames = (): string[] =>
  readdirSync(folder)
    .filter((name) => existsSync(resolve(folder, name, 'part.ts')))
    .sort();

export const listFile = (name: string): string => resolve(folder, name, 'unnoticed.txt');

const isTexts = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.length > 0 && value.every((item) => typeof item === 'string');

const isPart = (value: unknown): value is Part =>
  typeof value === 'object' &&
  value !== null &&
  'code' in value &&
  isTexts(value.code) &&
  'tests' in value &&
  isTexts(value.tests);

export async function loadPart(name: string): Promise<Part> {
  const module: unknown = await import(resolve(folder, name, 'part.ts'));
  const part = typeof module === 'object' && module !== null && 'default' in module ? module.default : undefined;
  if (!isPart(part)) throw new Error(`parts/${name}/part.ts has no part as its default export`);
  return part;
}

/** The files behind some patterns, relative to v2 and sorted. */
export function filesOf(patterns: readonly string[]): string[] {
  const without = patterns.filter((pattern) => pattern.startsWith('!')).map((pattern) => pattern.slice(1));
  const wanted = patterns.filter((pattern) => !pattern.startsWith('!'));
  return globSync(wanted, { cwd: v2, exclude: ['**/node_modules/**', ...without] }).sort();
}

export const isTest = (file: string): boolean => file.endsWith('.test.ts');
