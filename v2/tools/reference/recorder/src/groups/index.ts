import type { Group } from '../case.ts';
import { jobs } from './jobs/group.ts';
import { modMuRead } from './mod-mu-read/group.ts';
import { modMuTargets } from './mod-mu-targets/group.ts';
import { modMuWrite } from './mod-mu-write/group.ts';
import { subClash } from './sub-clash/group.ts';
import { subRequest } from './sub-request/group.ts';
import { subSurge } from './sub-surge/group.ts';
import { subWindow } from './sub-window/group.ts';

/** Every group of recordings, one line each. */
export const groups: readonly Group[] = [
  modMuRead,
  modMuWrite,
  subWindow,
  modMuTargets,
  jobs,
  subClash,
  subSurge,
  subRequest,
];
