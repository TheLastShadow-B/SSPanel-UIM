import type { DatabaseOptions } from '@panel/db/tools';
import { readTime, setClock } from '@panel/api/dev/file-clock.ts';
import { databaseOf, need } from './environment.ts';
import { Mailbox } from './mailbox.ts';

// What a flow works with. `copy.sh flows` puts the addresses into the environment.
export { Mailbox, type Mail } from './mailbox.ts';

/** The address of the copy, as the operator opens it too. No / at the end. */
export const copyUrl = (): string => need('PANEL_COPY_URL');

export const copyMailbox = (): Mailbox => new Mailbox(need('PANEL_COPY_MAILBOX'));

export const copyDatabase = (): DatabaseOptions => databaseOf(need('PANEL_COPY_DATABASE'));

/** Moves the clock of the copy for everybody who uses it. Flows that do this must not run at the same time as others. */
export const moveCopyClock = (time: string, options: { readonly running?: boolean } = {}): void => {
  setClock(need('PANEL_COPY_CLOCK'), readTime(time, need('PANEL_TIME_ZONE')), options);
};
