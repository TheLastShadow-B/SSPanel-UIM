import type { nodeRow } from '@panel/contract';
import { isUsableRate, rateAt } from '@panel/core';
import { fromPhpJson, phpHour, PhpMap, toPhpFloat, toPhpInt, type PhpValue } from '@panel/legacy';
import type { z } from 'zod';

export type Rate = z.infer<typeof nodeRow>['rate'];

export interface StoredRate {
  readonly traffic_rate: string;
  readonly is_dynamic_rate: number;
  readonly dynamic_rate_type: number;
  readonly dynamic_rate_config: string;
}

/** Everything else that stands in `dynamic_rate_type` counts as the curve. */
const linear = 1;

/**
 * The rate of a node: what is set, and what counts now. Traffic is billed by `rateOf` in ../node-api/node-rate.ts, which
 * reads the settings in the same way; a test compares the two.
 */
export function describeRate(node: StoredRate, now: Date, zone: string): Rate {
  const value = Number(node.traffic_rate);
  const isDynamic = node.is_dynamic_rate !== 0;
  const settings = fromPhpJson(node.dynamic_rate_config, { objects: true });
  const setting = (name: string): PhpValue => (settings instanceof PhpMap ? settings.get(name) : undefined) ?? null;
  const rate = {
    curve: node.dynamic_rate_type === linear ? ('linear' as const) : ('logistic' as const),
    highest: toPhpFloat(setting('max_rate')),
    highestAt: Number(toPhpInt(setting('max_rate_time'))),
    lowest: toPhpFloat(setting('min_rate')),
    lowestAt: Number(toPhpInt(setting('min_rate_time'))),
  };
  const { curve, highest, highestAt, lowest, lowestAt } = rate;
  const in_use = isDynamic && isUsableRate(rate);
  const isReadable = settings instanceof PhpMap && settings.size > 0;
  // JSON has no word for infinity
  const canBeSaid = [highest, highestAt, lowest, lowestAt].every((one) => Number.isSafeInteger(Math.trunc(one)));
  return {
    mode: isDynamic ? 'dynamic' : 'fixed',
    value,
    now: isDynamic ? rateAt(rate, Number(phpHour(now, zone))) : value,
    dynamic:
      isReadable && canBeSaid
        ? { in_use, curve, max: highest, max_hour: highestAt, min: lowest, min_hour: lowestAt }
        : null,
  };
}
