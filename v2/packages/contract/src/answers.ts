import { z } from 'zod';

/** A single item: {"data": …}. */
export const single = <T extends z.ZodType>(data: T) => z.object({ data });

/** A list, or one page of it: {"data": […], "meta": {"total": 25, "next_cursor": null}}. */
export const list = <T extends z.ZodType>(item: T) =>
  z.object({
    data: z.array(item),
    meta: z.object({
      total: z.int().nonnegative(),
      next_cursor: z.string().nullable().meta({ description: 'Where the next page starts; null on the last one' }),
    }),
  });
