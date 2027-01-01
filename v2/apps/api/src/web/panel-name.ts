import { setTimeout } from 'node:timers/promises';
import { readSettings } from '@panel/db';
import type { Services } from '../services.ts';

/** What the old panel calls itself when nobody gave it a name. */
const unnamed = 'SSPanel-UIM';
/** A page must open while the database is away, because it is what says so. */
const patienceMs = 1000;
/** How old the name may be. Anybody can ask for pages, as often as they like, and that must not reach the database. */
const readEveryMs = 10_000;

/**
 * The panel's name, the setting `app_name`. The database is asked for it at most once in ten seconds, for all pages
 * together and with one question at a time. While it does not answer, the last name that was read counts.
 */
export function panelName({
  database,
  log,
  clock,
  realTime,
}: Pick<Services, 'database' | 'log' | 'clock' | 'realTime'>): () => Promise<string> {
  let last = unnamed;
  let isUnderWay = false;
  let question: { readonly at: readonly number[]; readonly answer: Promise<void> } | undefined;
  // the clock of a local copy can stand still, and can be moved: ten seconds on either of the two are enough
  const now = (): number[] => [clock, realTime].map((one) => one.now().getTime());
  const isOld = (at: readonly number[]): boolean =>
    now().some((time, index) => Math.abs(time - (at[index] ?? 0)) >= readEveryMs);

  const read = async (): Promise<void> => {
    isUnderWay = true;
    try {
      const settings = await readSettings(database.unit(), ['app_name']);
      last = settings.text('app_name', unnamed).trim() || unnamed;
    } catch {
      log.warn('the name of the panel could not be read, so a page has the last one that was');
    } finally {
      isUnderWay = false;
    }
  };
  return async () => {
    if (!isUnderWay && (!question || isOld(question.at))) {
      const patience = setTimeout(patienceMs, undefined, { ref: false });
      question = { at: now(), answer: Promise.race([read(), patience]) };
    }
    // who comes later waits for the rest of that second, and then not at all
    await question?.answer;
    return last;
  };
}
