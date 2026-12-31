import { z } from 'zod';
import { modules } from './modules.ts';

/**
 * Everything that can go wrong, by its code: the status and a title. The pages choose their words by the
 * code; the title is for whoever reads the answer itself. A feature that needs a code of its own adds a line.
 */
export const problems = {
  invalid_request: { status: 400, title: 'The request cannot be read' },
  invalid_json: { status: 400, title: 'The body is not valid JSON' },
  invalid_idempotency_key: { status: 400, title: 'The Idempotency-Key header must be 1 to 255 visible characters' },
  not_signed_in: { status: 401, title: 'Not signed in, or the session ended' },
  wrong_email_or_password: { status: 401, title: 'The email address or the password is wrong' },
  second_step_required: {
    status: 403,
    title: 'This account needs a second step to sign in, and that cannot be done here yet',
  },
  account_banned: { status: 403, title: 'This account is banned. Its session says why' },
  insufficient_scope: { status: 403, title: 'This access does not include the module and level that are needed' },
  customers_only: { status: 403, title: 'Only a signed-in customer can do this' },
  cross_site_request: { status: 403, title: 'The request did not come from the panel' },
  invalid_csrf_token: { status: 403, title: 'The X-CSRF-Token header is missing or does not belong to this session' },
  not_found: { status: 404, title: 'This does not exist' },
  method_not_allowed: { status: 405, title: 'This address does not accept this method' },
  conflict: { status: 409, title: 'Someone else changed this in the meantime' },
  request_in_progress: { status: 409, title: 'The first request with this Idempotency-Key is still running' },
  body_too_large: { status: 413, title: 'The body is too large' },
  unsupported_media_type: { status: 415, title: 'The body must be application/json' },
  validation_failed: { status: 422, title: 'Some fields are not valid' },
  idempotency_key_reused: { status: 422, title: 'This Idempotency-Key belongs to a different request' },
  version_required: { status: 428, title: 'The version that the change starts from is missing' },
  too_many_requests: { status: 429, title: 'Too many requests' },
  internal_error: { status: 500, title: 'Something went wrong on the server' },
  too_busy: { status: 503, title: 'Too many people are signing in at this moment. Try again in a few seconds' },
  unavailable: { status: 503, title: 'A service that this needs does not answer' },
} as const;

export type ProblemCode = keyof typeof problems;

export const fieldProblem = z.object({
  field: z.string().meta({ description: 'Where it is, such as speed_limit_mbps or hosts.0.name' }),
  code: z.string().meta({ description: 'Such as required, too_large, too_small, invalid_type, invalid_format' }),
  message: z.string().meta({ description: 'For people, in the language of the panel' }),
});
export type FieldProblem = z.infer<typeof fieldProblem>;

/** Every answer that is not a success, as application/problem+json (RFC 9457). */
export const problem = z
  .object({
    type: z.literal('about:blank'),
    title: z.string(),
    status: z.int(),
    code: z.enum(Object.keys(problems)),
    errors: z.array(fieldProblem).optional().meta({ description: 'With validation_failed: one entry for each field' }),
    required: z
      .object({ module: z.enum(Object.keys(modules)), level: z.enum(['read', 'edit']) })
      .optional()
      .meta({ description: 'With insufficient_scope: what the access would have to include' }),
    request_id: z.string().meta({ description: 'The same as in the log of the server' }),
  })
  .meta({ id: 'Problem' });
export type Problem = z.infer<typeof problem>;
