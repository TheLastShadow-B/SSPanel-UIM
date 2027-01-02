import type { Wording } from '../../../wording/index.ts';
import type { Rate } from '../answers.ts';

/**
 * What the traffic of customers is multiplied with now, and how that changes in the course of a day. Hours that billing
 * does not accept count for nothing: then it is one rate all day, and they are shown as not in use.
 */
export function rateText(
  { mode, now, dynamic }: Rate,
  { rate: words }: Wording['nodes']['overview'],
): { readonly value: string; readonly more: string | null } {
  const value = words.times(now);
  if (mode === 'fixed') return { value, more: null };
  if (!dynamic) return { value, more: words.unreadable };
  const hours = words.hours(dynamic);
  return { value, more: dynamic.in_use ? `${hours}${words.curves[dynamic.curve]}` : words.notInUse(hours) };
}
