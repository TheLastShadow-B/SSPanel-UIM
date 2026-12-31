import { z } from 'zod';
import { dataWithEtag } from './answer.ts';
import type { NodeCall } from './mount.ts';
import { int64, whole } from './node.ts';

const rule = z.object({ id: int64, name: z.string(), text: z.string(), regex: z.string(), type: whole });

/** GET /mod_mu/func/detect_rules: what customers may not do. */
export async function detectRules({ request, db }: NodeCall) {
  const rules = await db
    .selectFrom('detect_list')
    .select(['id', 'name', 'text', 'regex', 'type'])
    .orderBy('id')
    .execute();
  return dataWithEtag(
    request,
    rules.map((row) => rule.parse(row)),
  );
}
