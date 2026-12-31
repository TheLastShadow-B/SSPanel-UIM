import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

/** The files in v2/recordings: their text by their path from there. */
export type Files = ReadonlyMap<string, string>;

/** Every file, whatever its name looks like: one that nothing makes is a fault, so it has to be seen. */
export const readFiles = (folder: string): Files =>
  new Map(
    readdirSync(folder, { recursive: true, withFileTypes: true })
      .filter((entry) => !entry.isDirectory())
      .map((entry) => join(entry.parentPath, entry.name))
      .sort()
      .map((file) => [relative(folder, file), readFileSync(file, 'utf8')]),
  );
