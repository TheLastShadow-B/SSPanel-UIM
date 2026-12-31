import type { Feature } from '../../routing/feature.ts';
import { aliveIp } from './alive-ip.ts';
import { done } from './answer.ts';
import { customers } from './customers.ts';
import { detectLog } from './detect-log.ts';
import { detectRules } from './detect-rules.ts';
import { nodeMount, type NodeRoute } from './mount.ts';
import { nodeInfo } from './node-info.ts';
import { probeReport } from './probe-report.ts';
import { probeSettings } from './probe-settings.ts';
import { traffic } from './traffic.ts';

/** One line for each address that nodes use. */
const routes: readonly NodeRoute[] = [
  { method: 'get', path: '/nodes/{id}/info', handle: nodeInfo },
  { method: 'get', path: '/nodes/{id}/tcp-probe', handle: probeSettings },
  { method: 'post', path: '/nodes/{id}/tcp-probe', handle: probeReport },
  { method: 'get', path: '/users', handle: customers },
  { method: 'post', path: '/users/traffic', handle: traffic },
  { method: 'post', path: '/users/aliveip', handle: aliveIp },
  { method: 'post', path: '/users/detectlog', handle: detectLog },
  { method: 'get', path: '/func/detect_rules', handle: detectRules },
  { method: 'get', path: '/func/ping', handle: () => done('Pong? Pong!') },
];

/** What the programs on the nodes ask for and report: /mod_mu. */
export const nodeApi: Feature = { name: 'node-api', raw: [nodeMount(routes)] };
