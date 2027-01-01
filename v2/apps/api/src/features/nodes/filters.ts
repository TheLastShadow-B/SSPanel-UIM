import type { nodeFilters, nodeRow } from '@panel/contract';
import type { z } from 'zod';

/** Says of each node whether all filters let it through. */
export function matcher(filters: z.output<typeof nodeFilters>): (node: z.input<typeof nodeRow>) => boolean {
  const { q, protocol, country, status, visible, level, group } = filters;
  // letter for letter, so that ß is not found by ss
  const sought = q === undefined ? undefined : new RegExp(RegExp.escape(q), 'iu');
  return (node) =>
    (sought === undefined || sought.test(node.name) || sought.test(node.address)) &&
    (protocol === undefined || node.protocol === protocol) &&
    (country === undefined || (node.country ?? 'none') === country) &&
    (status === undefined || (status === 'problem' ? node.problem !== null : node.status.state === status)) &&
    (visible === undefined || node.visible === (visible === 'true')) &&
    (level === undefined || node.level === level) &&
    (group === undefined || node.group === group);
}
