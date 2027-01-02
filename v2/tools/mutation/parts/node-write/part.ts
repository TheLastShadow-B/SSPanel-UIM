import type { Part } from '../../src/part.ts';

const folder = 'apps/api/src/features/node-api';
const files = (names: readonly string[]): string[] => names.map((name) => `${folder}/${name}.ts`);

/** What nodes report: traffic, addresses, broken rules and measurements. */
const part: Part = {
  code: files([
    'alive-ip',
    'customer-counters',
    'detect-log',
    'hourly-log',
    'node-rate',
    'probe-report',
    'report-line',
    'reports',
    'set-aside',
    'traffic',
    'traffic-sums',
  ]),
  tests: files([
    'hourly-log.test',
    'node-rate.test',
    'probe-report.test',
    'repeated.test',
    'report-line.test',
    'reports.test',
    'set-aside.test',
    'traffic.test',
  ]),
  // the whole group takes a minute for each change; the rest of it shows nothing more about these files
  secondCheck: {
    name: 'recordings',
    args: ['mod_mu-write/traffic', 'mod_mu-write/dynamic-rate/node', 'mod_mu-write/probe-report'],
  },
};
export default part;
