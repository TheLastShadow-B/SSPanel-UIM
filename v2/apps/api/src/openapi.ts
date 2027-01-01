import { OpenAPIHono, createRoute } from '@hono/zod-openapi';
import { problem } from '@panel/contract';
import { z } from 'zod';
import type { Feature } from './routing/feature.ts';
import type { Access, Route } from './routing/route.ts';
import { secureCookies } from './sessions/cookie.ts';

const failures: Readonly<Record<number, string>> = {
  401: 'Not signed in',
  403: 'Signed in, but not allowed',
  404: 'There is none with this number or name',
  422: 'Some fields are not valid',
};

function failuresOf(route: Route): string[] {
  const codes: number[] = [];
  if (route.access !== 'public') codes.push(401, 403);
  // what the address names can be missing
  if (route.params) codes.push(404);
  if (route.params ?? route.query ?? route.body) codes.push(422);
  return [...codes.map(String), 'default'];
}

const repeatable = z.object({
  'idempotency-key': z
    .string()
    .min(1)
    .max(255)
    .optional()
    .meta({ description: 'Send the same value again after a lost connection, and the request still runs only once' }),
});

/** Who may use it, for programs: agents' tools and the page where access is granted. */
const accessFields = (access: Access): object =>
  typeof access === 'string' ? { 'x-access': access } : { 'x-module': access.module, 'x-level': access.level };

type Responses = Parameters<typeof createRoute>[0]['responses'];

function describeRoute(route: Route): ReturnType<typeof createRoute> {
  const responses: Responses = {};
  for (const [status, { description, schema }] of Object.entries(route.answers)) {
    responses[status] = { description, ...(schema && { content: { 'application/json': { schema } } }) };
  }
  for (const status of failuresOf(route)) {
    responses[status] = {
      description: failures[Number(status)] ?? 'Any other failure',
      content: { 'application/problem+json': { schema: problem } },
    };
  }
  return createRoute({
    method: route.method,
    path: route.path,
    summary: route.summary,
    ...accessFields(route.access),
    security:
      route.access === 'public'
        ? []
        : typeof route.access === 'string'
          ? [{ session: [] }]
          : [{ session: [] }, { key: [] }],
    request: {
      ...(route.method === 'post' && route.access !== 'public' && { headers: repeatable }),
      ...(route.params && { params: route.params }),
      ...(route.query && { query: route.query }),
      ...(route.body && { body: { content: { 'application/json': { schema: route.body } }, required: true } }),
    },
    responses,
  });
}

/** The published description of the API, OpenAPI 3.1, made from the routes themselves. */
export function describeApi(features: readonly Feature[]): object {
  const { openAPIRegistry, getOpenAPI31Document } = new OpenAPIHono();
  openAPIRegistry.registerComponent('securitySchemes', 'session', {
    type: 'apiKey',
    in: 'cookie',
    name: secureCookies.session.name,
    description:
      'The login of the panel. What changes something needs its token in X-CSRF-Token too. What reads may bring it, and is refused when it belongs to another login.',
  });
  openAPIRegistry.registerComponent('securitySchemes', 'key', { type: 'http', scheme: 'bearer' });
  for (const route of features.flatMap((feature) => feature.routes ?? [])) {
    openAPIRegistry.registerPath(describeRoute(route));
  }
  const document = getOpenAPI31Document({ openapi: '3.1.0', info: { title: 'Panel', version: '1' } });
  for (const { get, post, put, patch, delete: remove } of Object.values(document.paths ?? {})) {
    for (const parameter of [get, post, put, patch, remove].flatMap((operation) => operation?.parameters ?? [])) {
      // an address without one of its parameters is another address, whatever the schema would accept
      if ('in' in parameter && parameter.in === 'path') parameter.required = true;
    }
  }
  return document;
}
