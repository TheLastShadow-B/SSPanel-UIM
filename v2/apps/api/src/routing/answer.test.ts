import { expect, test } from 'vitest';
import { z } from 'zod';
import { single } from '@panel/contract';
import { answerChecker, describedOnly } from './answer.ts';
import { defineRoute, type Answers } from './route.ts';

const keep = (schema: z.ZodType, value: unknown): [unknown, string[]] => {
  const extra: string[] = [];
  return [describedOnly(z.toJSONSchema(schema, { io: 'output' }), value, extra), extra];
};

test('what is not described is left out, however deep it is', () => {
  const item = z.object({ id: z.int() }).meta({ id: 'AnswerTestItem' });
  expect(keep(z.object({ a: item, b: z.array(item) }), { a: { id: 1, x: 1 }, b: [{ id: 2, y: 1 }], z: 1 })).toEqual([
    { a: { id: 1 }, b: [{ id: 2 }] },
    ['body.a.x', 'body.b.0.y', 'body.z'],
  ]);
  expect(keep(z.record(z.string(), item), { one: { id: 1, x: 1 } })).toEqual([{ one: { id: 1 } }, ['body.one.x']]);
  expect(keep(z.tuple([item, z.string()]), [{ id: 1, x: 1 }, 'a'])).toEqual([[{ id: 1 }, 'a'], ['body.0.x']]);
  expect(keep(z.intersection(item, z.object({ name: z.string() })), { id: 1, name: 'a', x: 1 })).toEqual([
    { id: 1, name: 'a' },
    ['body.x'],
  ]);
});

test('an object where a text is described is left out as a whole', () => {
  expect(keep(z.object({ owner: z.string().nullable() }), { owner: { passwd: 'x' } })).toEqual([{}, ['body.owner']]);
  expect(keep(z.object({ owner: z.string().nullable() }), { owner: null })).toEqual([{ owner: null }, []]);
});

test('of several forms of an object, the one it has decides', () => {
  const either = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('a'), id: z.int() }),
    z.object({ kind: z.literal('b'), note: z.string() }),
  ]);
  expect(keep(either, { kind: 'a', id: 1, note: 'x' })).toEqual([{ kind: 'a', id: 1 }, ['body.note']]);
});

test('names that every object has are not taken for described ones', () => {
  expect(keep(z.object({ id: z.int() }), JSON.parse('{"id":1,"constructor":1,"__proto__":2}'))[1]).toEqual([
    'body.constructor',
    'body.__proto__',
  ]);
});

const checkerOf = (answers: Answers) =>
  answerChecker({
    method: 'get',
    path: '/api/v1/x',
    access: 'public',
    summary: 'x',
    answers,
    handle: () => ({ status: 200 }),
  });

test('a name that zod never returns is sent, and is no mistake', () => {
  const schema = single(z.record(z.string(), z.unknown()));
  const route = defineRoute(
    {
      method: 'get',
      path: '/api/v1/a',
      access: 'public',
      summary: 'A',
      answers: { 200: { description: 'It', schema } },
    },
    () => ({ status: 200, body: { data: {} } }),
  );
  const body: unknown = JSON.parse('{"data":{"a":1,"__proto__":{"__proto__":2}}}');
  expect(answerChecker(route)({ status: 200, body })).toEqual({ status: 200, text: JSON.stringify(body), wrong: [] });
});

test('dates are described as the text they become', () => {
  const check = checkerOf({ 200: { description: 'x', schema: single(z.iso.datetime()) } });
  expect(check({ status: 200, body: { data: new Date('2026-01-31T00:00:00Z') } })).toEqual({
    status: 200,
    text: '{"data":"2026-01-31T00:00:00.000Z"}',
    wrong: [],
  });
});

test('a schema that changes the answer, and a status that is not described, are found', () => {
  const check = checkerOf({
    200: { description: 'x', schema: z.object({ a: z.int().default(1) }) },
    204: { description: 'x', schema: null },
  });
  expect(check({ status: 200, body: {} }).wrong).toHaveLength(1);
  expect(check({ status: 204, body: {} }).wrong).toHaveLength(1);
  expect(check({ status: 204 })).toEqual({ status: 204, text: null, wrong: [] });
  expect(() => check({ status: 201, body: {} })).toThrow('does not describe an answer 201');
});

test('the types hold a handler to the description of its route', () => {
  const definition = {
    method: 'get',
    path: '/api/v1/x/{id}',
    access: 'customer',
    summary: 'x',
    params: z.object({ id: z.coerce.number() }),
    answers: { 200: { description: 'x', schema: single(z.object({ id: z.int() })) } },
  } as const;
  defineRoute(definition, ({ params, principal }) => ({
    status: 200,
    body: { data: { id: params.id + principal.customer.id } },
  }));
  // @ts-expect-error the body has another shape
  defineRoute(definition, () => ({ status: 200, body: { data: { id: 'text' } } }));
  // @ts-expect-error the status is not described
  defineRoute(definition, () => ({ status: 201, body: { data: { id: 1 } } }));
  // @ts-expect-error records cannot be changed, so the module has no such level
  defineRoute({ ...definition, access: { module: 'records', level: 'edit' } }, () => ({
    status: 200,
    body: { data: { id: 1 } },
  }));
  // @ts-expect-error a route says who may use it
  defineRoute({ ...definition, access: undefined }, () => ({ status: 200, body: { data: { id: 1 } } }));
});
