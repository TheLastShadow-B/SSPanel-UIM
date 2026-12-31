import { expect, test } from 'vitest';
import { compareDescriptions } from './compare.ts';

const operation = { summary: 'a', responses: { 200: { description: 'b' } } };
const document = {
  openapi: '3.1.0',
  paths: { '/a': { get: operation } },
  components: { schemas: { A: { type: 'object' } } },
};

test('the same description has no difference, whatever the order of its keys', () => {
  const other = { components: document.components, paths: document.paths, openapi: '3.1.0' };
  expect(compareDescriptions(document, other)).toEqual({ total: 3, differences: [] });
});

test('each operation and component is compared by itself', () => {
  const changed = {
    ...document,
    paths: { '/a': { get: { ...operation, responses: { 200: { description: 'c' } } }, post: operation } },
    components: { schemas: { B: {} } },
  };
  expect(compareDescriptions(document, changed)).toEqual({
    total: 5,
    differences: [
      'GET /a differs from openapi.json at responses.200.description',
      'schemas A is in openapi.json, but the server does not have it',
      'POST /a is not in openapi.json',
      'schemas B is not in openapi.json',
    ],
  });
});
