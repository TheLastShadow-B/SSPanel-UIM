import { z } from 'zod';

/** A single item: {"data": …}. */
export const single = <T extends z.ZodType>(data: T) => z.object({ data });

const meta = z.object({
  total: z.int().nonnegative(),
  next_cursor: z.string().nullable().meta({ description: 'Where the next page starts; null on the last one' }),
});

/** A list, or one page of it: {"data": […], "meta": {"total": 25, "next_cursor": null}}. */
export const list = <T extends z.ZodType>(item: T) => z.object({ data: z.array(item), meta });

/** A list that can be filtered. It says how many there are without the filters too, so a page can name what they hide. */
export const filteredList = <T extends z.ZodType>(item: T) =>
  z.object({
    data: z.array(item),
    meta: meta.extend({
      total: z.int().nonnegative().meta({ description: 'How many the filters let through' }),
      total_unfiltered: z.int().nonnegative().meta({ description: 'How many there are without the filters' }),
    }),
  });
