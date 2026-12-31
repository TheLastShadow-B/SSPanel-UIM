import type { Group } from '../../case.ts';
import { aliveIp } from './alive-ip.ts';
import { detectLog } from './detect-log.ts';
import { limits } from './limits.ts';
import { probeReport } from './probe-report.ts';
import { dynamicRate, traffic } from './traffic.ts';

export const modMuWrite: Group = {
  name: 'mod_mu-write',
  size: 'small',
  files: [traffic, dynamicRate, aliveIp, detectLog, probeReport, limits],
};
