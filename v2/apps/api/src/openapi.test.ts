import { expect, test } from 'vitest';
import { describeApi } from './openapi.ts';
import { example } from './testing/example.ts';

test('the description names access, input, answers and failures of every route', () => {
  expect(describeApi([example])).toMatchObject({
    openapi: '3.1.0',
    paths: {
      '/api/v1/admin/things': {
        get: {
          'x-module': 'nodes',
          'x-level': 'read',
          security: [{ session: [] }, { key: [] }],
          parameters: [{ name: 'sort', in: 'query', required: false }],
          responses: {
            200: { content: { 'application/json': { schema: { required: ['data', 'meta'] } } } },
            401: { content: { 'application/problem+json': { schema: { $ref: '#/components/schemas/Problem' } } } },
            403: {},
            422: {},
            default: {},
          },
        },
        post: {
          'x-level': 'edit',
          parameters: [{ name: 'idempotency-key', in: 'header', required: false }],
          requestBody: { required: true, content: { 'application/json': { schema: { required: ['name'] } } } },
        },
      },
      '/api/v1/admin/things/{id}': {
        delete: {
          parameters: [{ name: 'id', in: 'path', required: true }],
          responses: { 204: { description: 'It is gone' }, 404: {} },
        },
      },
      '/api/v1/me/thing': { get: { 'x-access': 'customer', security: [{ session: [] }] } },
      '/api/v1/session': { post: { 'x-access': 'public', security: [] } },
    },
  });
});
