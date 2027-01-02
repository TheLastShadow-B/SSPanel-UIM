import { readFileSync } from 'node:fs';

/** Texts that stand in the secrets of the made-up data and nowhere else. */
export function canaries(): readonly string[] {
  const file = new URL('../../../../tools/dataset/src/canaries.json', import.meta.url);
  return [...readFileSync(file, 'utf8').matchAll(/"text": "([^"]+)"/g)].flatMap(([, text]) => text ?? []);
}
