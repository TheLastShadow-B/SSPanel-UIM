/**
 * Two addresses for the flows of apps/web, until the panel has pages that read and change something: `/api/v1/example`
 * says what the account wrote last, and takes something new. The server of the check `web-flows` loads this before it
 * starts (`node --import`), so what is delivered does not have them. Everything in front of them is real: who is signed
 * in, the token against forged requests, and the check of the body.
 */
import { features } from '@panel/api/src/features/index.ts';
import { defineRoute } from '@panel/api/src/routing/route.ts';
import type { Feature } from '@panel/api/src/routing/feature.ts';
import type { Unit } from '@panel/db';
import { z } from 'zod';

const answers = {
  200: {
    description: 'What the account wrote last',
    schema: z.object({ data: z.object({ text: z.string(), author: z.string() }) }),
  },
} as const;
const written = new Map<number, string>();

async function noteOf(db: Unit, id: number) {
  const { email } = await db.selectFrom('user').select('email').where('id', '=', String(id)).executeTakeFirstOrThrow();
  return { status: 200, body: { data: { text: written.get(id) ?? '', author: email } } } as const;
}

const example: Feature = {
  name: 'example',
  routes: [
    defineRoute(
      { method: 'get', path: '/api/v1/example', access: 'customer', summary: 'Read the note', answers },
      ({ principal, db }) => noteOf(db, principal.customer.id),
    ),
    defineRoute(
      {
        method: 'post',
        path: '/api/v1/example',
        access: 'customer',
        summary: 'Write a note',
        body: z.strictObject({ text: z.string().min(1).max(200) }),
        answers,
      },
      ({ principal, body, db }) => {
        written.set(principal.customer.id, body.text);
        return noteOf(db, principal.customer.id);
      },
    ),
  ],
};
if (!Array.isArray(features)) throw new TypeError('the features of the server are not a list');
features.push(example);
