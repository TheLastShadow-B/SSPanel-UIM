import type { CaseFile } from '../../case.ts';
import { access as accessOf, moreAccess } from '../access.ts';

const routes = [
  ['ping', '/func/ping'],
  ['detect-rules', '/func/detect_rules'],
  ['node-info', '/nodes/1/info'],
  ['probe-config', '/nodes/1/tcp-probe'],
  ['users', '/users', 'node_id=1'],
] as const;

export const access: CaseFile = {
  name: 'access',
  cases: (dataset) => [
    ...routes.flatMap(([route, path, query = '']) =>
      accessOf({ method: 'GET', path, query }, (part) => `${route}-${part}`),
    ),
    ...moreAccess('/func/ping', dataset),
  ],
};
