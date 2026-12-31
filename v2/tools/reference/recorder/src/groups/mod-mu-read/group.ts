import type { Group } from '../../case.ts';
import { access } from './access.ts';
import { etag } from './etag.ts';
import { limits, limitWindow } from './limits.ts';
import { nodeInfo } from './node-info.ts';
import { detectRules, ping, probeConfig } from './others.ts';
import { routing } from './routing.ts';
import { users } from './users.ts';

export const modMuRead: Group = {
  name: 'mod_mu-read',
  size: 'small',
  files: [access, nodeInfo, users, etag, detectRules, probeConfig, ping, routing, limits, limitWindow],
};
