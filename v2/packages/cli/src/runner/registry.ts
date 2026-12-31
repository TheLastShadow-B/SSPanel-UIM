import { existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { isObject } from '../lib/json.ts';
import type { Check } from './check.ts';

const folder = resolve(import.meta.dirname, '../checks');

export const checkNames = (): string[] =>
  readdirSync(folder)
    .filter((name) => existsSync(resolve(folder, name, 'check.ts')))
    .sort();

const isCheck = (value: unknown): value is Check =>
  isObject(value) &&
  typeof value['name'] === 'string' &&
  typeof value['goal'] === 'string' &&
  Array.isArray(value['needs']) &&
  typeof value['run'] === 'function';

/** Loads one check. A check that cannot be loaded still counts: it reports that it did not run. */
export async function loadCheck(name: string): Promise<Check> {
  const broken = (reason: string): Check => ({
    name,
    goal: '(this check cannot be loaded)',
    needs: [],
    run: () => Promise.resolve({ notRun: reason }),
  });
  try {
    const module: unknown = await import(resolve(folder, name, 'check.ts'));
    const check = isObject(module) ? module['default'] : undefined;
    if (!isCheck(check)) return broken('its check.ts has no check as its default export');
    if (check.name !== name) return broken(`it calls itself "${check.name}" but lives in the folder "${name}"`);
    return check;
  } catch (error) {
    return broken(`it cannot be loaded: ${String(error)}`);
  }
}
