import { resolve } from 'node:path';

/** The repository. Paths in messages are relative to it. */
export const root = resolve(import.meta.dirname, '../../../../..');
export const v2 = resolve(root, 'v2');
/** Detailed output. Git ignores it, and the runner brings it back to the developer's machine. */
export const out = resolve(v2, '.out');
