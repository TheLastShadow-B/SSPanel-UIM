import { rateAt } from '@panel/core';
import type { Unit } from '@panel/db';
import { fromPhpJson, phpHour, toPhpFloat, toPhpInt } from '@panel/legacy';
import { z } from 'zod';
import { whole } from './node.ts';
import { field } from './reports.ts';

const row = z.object({
  traffic_rate: z.string().regex(/^[0-9]+(\.[0-9]+)?$/),
  is_dynamic_rate: whole,
  dynamic_rate_type: whole,
  dynamic_rate_config: z.string(),
});

const linear = 1;

/** With what the node multiplies traffic now: always the same, or by the hour of the day in the panel's zone. */
export async function rateOf(db: Unit, nodeId: string, now: Date, zone: string): Promise<number> {
  const node = row.parse(
    await db
      .selectFrom('node')
      .select(['traffic_rate', 'is_dynamic_rate', 'dynamic_rate_type', 'dynamic_rate_config'])
      .where('id', '=', nodeId)
      .executeTakeFirst(),
  );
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
