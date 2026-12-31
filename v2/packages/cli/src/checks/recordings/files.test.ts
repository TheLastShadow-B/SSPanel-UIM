import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { readFiles } from './files.ts';

test('every file is read, whatever its name looks like', () => {
  const folder = mkdtempSync(join(tmpdir(), 'panel-recordings-'));
  try {
    mkdirSync(join(folder, 'group'));
    for (const name of ['group/users.txt', 'group/notes', 'group/.hidden', 'README']) writeFileSync(join(folder, name), name);
    expect([...readFiles(folder)]).toEqual(
      ['README', 'group/.hidden', 'group/notes', 'group/users.txt'].map((name) => [name, name]),
    );
  } finally {
    rmSync(folder, { recursive: true });
  }
});
