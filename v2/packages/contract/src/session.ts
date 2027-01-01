import { z } from 'zod';
import { single } from './answers.ts';

/** What somebody sends to sign in. */
export const newSession = z.strictObject({
  email: z.string().trim().min(1).max(255).meta({ description: 'Capital and small letters are the same' }),
  password: z.string(),
  remember: z
    .boolean()
    .default(false)
    .meta({ description: 'Whether to stay signed in for days, also when the browser was closed' }),
});
export type NewSession = z.input<typeof newSession>;

/** Who is signed in, and what a page needs to work as that account. */
export const session = single(
  z
    .object({
      account: z.object({
        id: z.int(),
        name: z.string(),
        email: z.string(),
        operator: z.boolean().meta({ description: 'Whether the account runs the panel' }),
        banned: z.boolean().meta({ description: 'A banned account gets account_banned from every other address' }),
        banned_reason: z.string().nullable().meta({ description: 'Null when there is none' }),
      }),
      ends_at: z.iso.datetime().meta({ description: 'When the session ends if it is not used until then' }),
      csrf_token: z
        .string()
        .meta({
          description:
            'Goes into X-CSRF-Token: every request that changes something needs it, and one that reads may bring it',
        }),
    })
    .meta({ id: 'Session' }),
);
export type Session = z.infer<typeof session>['data'];
