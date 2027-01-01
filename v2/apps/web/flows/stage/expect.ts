import { expect as usual } from 'playwright/test';
import { patienceMs } from '../../tools/steps.ts';

/** Waits for what it expects. */
export const expect = usual.configure({ timeout: patienceMs });
