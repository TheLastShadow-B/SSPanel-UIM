import { readFileSync } from 'node:fs';
import { loadDataset, parseDataset } from '@panel/db/tools';
import { parseJson } from '../../lib/json.ts';
import { databaseSettings, SettingsError } from './settings.ts';

export async function load([file, into, name, ...more]: readonly string[]): Promise<number> {
  if (file === undefined || into !== '--into' || name === undefined || more.length > 0) {
    throw new SettingsError('usage: panel db load <file> --into <database>');
  }
  const settings = databaseSettings();
  if (settings.name !== name) throw new SettingsError('PANEL_DB_NAME: names another database than --into');
  let content: unknown;
  try {
    content = parseJson(readFileSync(file, 'utf8'));
  } catch {
    throw new SettingsError('the file cannot be read, or is not JSON');
  }
  const { rows, untouched } = await loadDataset(settings, parseDataset(content));
  console.log(`${rows} rows loaded`);
  if (untouched.length > 0) console.log(`left as they were, with rows: ${untouched.join(', ')}`);
  return 0;
}
