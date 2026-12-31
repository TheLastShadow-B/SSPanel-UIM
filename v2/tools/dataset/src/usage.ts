import { localDate, moment } from './moment.ts';
import type { Row } from './table.ts';

const today = localDate(moment);
const hours = (value: (hour: number) => number): string =>
  JSON.stringify(Array.from({ length: 24 }, (_, h) => value(h)));

/** What customers used in each hour of a day. Only those that customers.ts names have any. */
const written: readonly (readonly [customer: number, date: string, usage: string])[] = [
  [61, today, hours((hour) => (hour < 9 ? 1000 * hour : 0))],
  [61, localDate(moment - 86_400), hours(() => 5)],
  [62, localDate(moment - 86_400), hours((hour) => hour)],
  [63, today, '{}'],
  [64, today, '[1,2,3]'],
  [65, today, '5'],
  [66, today, hours((hour) => hour + 0.5)],
  [67, today, hours(() => 1)],
  [67, today, hours(() => 2)],
];

export const usage = (): readonly Row<'hourly_usage'>[] =>
  written.map(([customer, date, text], index) => ({
    id: String(index + 1),
    user_id: String(customer),
    date,
    usage: text,
  }));
