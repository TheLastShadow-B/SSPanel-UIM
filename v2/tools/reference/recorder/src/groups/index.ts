import type { Group } from '../case.ts';
import { jobs } from './jobs/group.ts';
import { modMuRead } from './mod-mu-read/group.ts';
import { modMuWrite } from './mod-mu-write/group.ts';

/** Every group of recordings, one line each. */
export const groups: readonly Group[] = [modMuRead, modMuWrite, jobs];
