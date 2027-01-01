import { rateAt } from '@panel/core';
import { fromPhpJson, phpHour, toPhpFloat, toPhpInt } from '@panel/legacy';
import type { NodeRow } from './node.ts';
import { field } from './reports.ts';

const linear = 1;

/** With what the node multiplies traffic now: always the same, or by the hour of the day in the panel's zone. */
export function rateOf(node: NodeRow, now: Date, zone: string): number {
  if (node.is_dynamic_rate === 0) return Number(node.traffic_rate);

  // what is not there is 0, and where everything is 0 nothing is billed
  const settings = fromPhpJson(node.dynamic_rate_config, { objects: true });
  return rateAt(
    {
      curve: node.dynamic_rate_type === linear ? 'linear' : 'logistic',
      highest: toPhpFloat(field(settings, 'max_rate')),
      highestAt: Number(toPhpInt(field(settings, 'max_rate_time'))),
      lowest: toPhpFloat(field(settings, 'min_rate')),
      lowestAt: Number(toPhpInt(field(settings, 'min_rate_time'))),
    },
    Number(phpHour(now, zone)),
  );
}
