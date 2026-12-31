import type { Group } from '../../case.ts';
import { access } from './access.ts';
import { customers } from './customers.ts';
import { headers } from './headers.ts';
import { limits } from './limits.ts';
import { log } from './log.ts';

export const subRequest: Group = {
  name: 'sub-request',
  size: 'sub',
  files: [access, limits, headers, log, ...customers],
};
