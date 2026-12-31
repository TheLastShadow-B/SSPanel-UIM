import { z } from 'zod';
import { single } from './answers.ts';

export const health = single(
  z
    .object({
      up: z.literal(true),
      database: z.boolean().meta({ description: 'Whether the database answers' }),
      redis: z.boolean().meta({ description: 'Whether Redis answers' }),
    })
    .meta({ id: 'Health' }),
);
