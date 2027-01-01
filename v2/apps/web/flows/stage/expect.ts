import { expect as usual } from 'playwright/test';

/** Waits for what it expects. Everything is on this machine, so what is not there after this long will not come. */
export const expect = usual.configure({ timeout: 8000 });
