import { setTimeout } from 'node:timers/promises';
import { readSettings } from '@panel/db';
import type { Services } from '../services.ts';

/** What the old panel calls itself when nobody gave it a name. */
const unnamed = 'SSPanel-UIM';
/** A page must open while the database is away, because it is what says so. */
const patienceMs = 1000;

/**
 * Asks for the panel's name, the setting `app_name`, as it is at that moment. Without the database the last name that
 * was read counts.
 */
export function panelName({ database, log }: Pick<Services, 'database' | 'log'>): () => Promise<string> {
  let last = unnamed;
  const read = async (): Promise<void> => {
    const settings = await readSettings(database.unit(), ['app_name']);
    last = settings.text('app_name', unnamed).trim() || unnamed;
  };
  return async () => {
    const reading = read().catch(() => {
      log.warn('the name of the panel could not be read, so a page has the last one that was');
    });
    await Promise.race([reading, setTimeout(patienceMs, undefined, { ref: false })]);
    return last;
  };
}
