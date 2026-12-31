import { list, single } from '@panel/contract';
import { z } from 'zod';
import type { Principal } from '../access/principal.ts';
import type { Feature } from '../routing/feature.ts';
import type { RawReply } from '../routing/raw.ts';
import { defineRoute } from '../routing/route.ts';

// Routes that exist only in the tests of the foundation: one of each kind that a feature can have.

const thing = z.object({ id: z.int(), name: z.string() });
const newThing = z.strictObject({ name: z.string().min(1).max(20), limit: z.int().max(65535).optional() });
const byId = z.object({ id: z.coerce.number().int() });

/** What the handlers were asked to do, so that a test can count it. */
export const calls: string[] = [];
/** Set by a test: runs inside the handler that creates. */
export const during: { create: (body: unknown) => Promise<void> | void } = { create: () => undefined };

export const example: Feature = {
  name: 'example',
  routes: [
    defineRoute(
      {
        method: 'get',
        path: '/api/v1/admin/things',
        access: { module: 'nodes', level: 'read' },
        summary: 'The things',
        query: z.object({ sort: z.enum(['name', 'id']).default('id') }),
        answers: { 200: { description: 'The things', schema: list(thing) } },
      },
      ({ query }) => ({
        status: 200,
        body: { data: [{ id: 1, name: query.sort }], meta: { total: 1, next_cursor: null } },
      }),
    ),
    defineRoute(
      {
        method: 'post',
        path: '/api/v1/admin/things',
        access: { module: 'nodes', level: 'edit' },
        summary: 'Create a thing',
        body: newThing,
        bodyLimit: 200,
        answers: { 201: { description: 'The new thing', schema: single(thing) } },
      },
      async ({ body, principal }) => {
        calls.push(`${principal.id} creates ${body.name}`);
        await during.create(body);
        return {
          status: 201,
          body: { data: { id: calls.length, name: body.name } },
          headers: { location: `/api/v1/admin/things/${calls.length}` },
        };
      },
    ),
    defineRoute(
      {
        method: 'delete',
        path: '/api/v1/admin/things/{id}',
        access: { module: 'nodes', level: 'edit' },
        summary: 'Delete a thing',
        params: byId,
        answers: { 204: { description: 'It is gone', schema: null } },
      },
      ({ params }) => {
        calls.push(`delete ${params.id}`);
        return { status: 204, body: undefined };
      },
    ),
    defineRoute(
      {
        method: 'get',
        path: '/api/v1/me/thing',
        access: 'customer',
        summary: 'My thing',
        answers: { 200: { description: 'My thing', schema: single(thing) } },
      },
      ({ principal }) => ({ status: 200, body: { data: { id: principal.customer.id, name: principal.id } } }),
    ),
    defineRoute(
      {
        method: 'post',
        path: '/api/v1/session',
        access: 'public',
        summary: 'Sign in',
        body: z.object({ email: z.string(), password: z.string() }),
        answers: { 200: { description: 'Signed in', schema: single(z.object({ ok: z.boolean() })) } },
      },
      () => ({ status: 200, body: { data: { ok: true } }, headers: { 'set-cookie': ['a=1', 'b=2'] } }),
    ),
  ],
};

export const reader: Principal = { id: 'agent:1', grants: { nodes: 'read' } };
export const editor: Principal = { id: 'agent:2', grants: { nodes: 'edit' } };
export const operator: Principal = { id: 'customer:1', grants: 'full', customer: { id: 1 }, session: 'login one' };
export const customer: Principal = { id: 'customer:2', grants: {}, customer: { id: 2 }, session: 'login two' };
export const callers = { reader, editor, operator, customer };

const text = (status: number, body: string): RawReply => ({ status, headers: [['X-Kind', 'raw']], body });

/** Raw addresses, as /mod_mu and /sub will have them. */
export const rawExample: Feature = {
  name: 'raw-example',
  raw: [
    {
      prefix: '/mod_mu',
      guardedBy: 'nothing, in a test',
      bodyLimit: 100,
      routes: [
        {
          method: 'get',
          path: '/nodes/{id}/info',
          handle: ({ params }) => ({
            status: 200,
            headers: [
              ['Content-Type', 'application/json'],
              ['ETag', 'W/"x"'],
              ['X-Twice', '1'],
              ['X-Twice', '2'],
            ],
            body: `{"ret":1,  "data":"${params['id'] ?? ''}"}\n`,
          }),
        },
        {
          method: 'get',
          path: '/bytes',
          handle: () => ({ status: 299, headers: [], body: Buffer.from([0, 255, 10]) }),
        },
        { method: 'post', path: '/echo', handle: async ({ body }) => ({ ...text(200, ''), body: await body() }) },
        {
          method: 'post',
          path: '/broken',
          handle: async ({ body }) => {
            throw new Error(`cannot store ${Buffer.from(await body()).toString()}`);
          },
        },
      ],
      otherwise: () => text(404, 'no such address'),
      failure: () => text(500, 'broken'),
    },
  ],
};
