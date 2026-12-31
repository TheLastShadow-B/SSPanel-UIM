// Writes a dataset to a file: node v2/tools/dataset/src/main.ts <seed> <small|large|targets|sub> <file>
import { writeFileSync } from 'node:fs';
import { checksum, isSize, makeDataset } from './dataset.ts';

const [seed = '', size = '', file] = process.argv.slice(2);
if (!/^\d+$/.test(seed) || !isSize(size) || file === undefined) {
  console.error('usage: node v2/tools/dataset/src/main.ts <seed> <small|large|targets|sub> <file>');
  process.exitCode = 2;
} else {
  const dataset = makeDataset(Number(seed), size);
  writeFileSync(file, JSON.stringify(dataset));
  const rows = dataset.tables.reduce((sum, table) => sum + table.rows.length, 0);
  console.log(`${rows} rows in ${dataset.tables.length} tables, sha256 ${checksum(dataset)}`);
}
