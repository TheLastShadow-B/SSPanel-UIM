import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import type { Answer, Route } from './route.ts';

/** A handler returned something that its route does not describe. Names the places, never the values. */
export class AnswerMismatch extends Error {
  override readonly name = 'AnswerMismatch';
}

type Node = z.core.JSONSchema.JSONSchema;
type MaybeNode = Node | boolean | undefined;

/** The parts of a JSON schema that say something about a value directly, with references and choices resolved. */
function leaves(node: MaybeNode, definitions: Readonly<Record<string, MaybeNode>>): Node[] {
  if (node === undefined || node === false) return [];
  if (node === true) return [{}];
  if (node.$ref !== undefined) return leaves(definitions[node.$ref.replace('#/$defs/', '')], definitions);
  const choices = node.anyOf ?? node.oneOf ?? node.allOf;
  return choices ? choices.flatMap((choice) => leaves(choice, definitions)) : [node];
}

const isAnything = (node: Node): boolean =>
  !['type', 'enum', 'const', 'not', 'properties', 'items'].some((key) => key in node);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Whether this is the branch that an object belongs to, when the branches are told apart by a constant. */
const fits = (node: Node, value: Readonly<Record<string, unknown>>): boolean =>
  Object.entries(node.properties ?? {}).every(
    ([key, property]) => typeof property === 'boolean' || property.const === undefined || property.const === value[key],
  );

/** Keeps of a value only what the schema describes, and writes the places of everything else to `extra`. */
export function describedOnly(schema: Node, value: unknown, extra: string[]): unknown {
  const definitions = schema.$defs ?? {};
  const keep = (nodes: readonly Node[], value: unknown, place: string): unknown => {
    if (nodes.some(isAnything)) return value;
    if (Array.isArray(value)) {
      const lists = nodes.filter((node) => node.type === 'array');
      if (lists.length > 0) {
        return value.map((item: unknown, index) => {
          const items = lists.flatMap((node) => {
            const own = node.prefixItems?.[index] ?? (Array.isArray(node.items) ? undefined : node.items);
            return leaves(own, definitions);
          });
          return keep(items, item, `${place}.${index}`);
        });
      }
    } else if (isRecord(value)) {
      const objects = nodes.filter((node) => node.type === 'object' && fits(node, value));
      if (objects.length > 0) {
        const kept: [string, unknown][] = [];
        for (const [key, inner] of Object.entries(value)) {
          const own = objects.flatMap((node) => {
            const described = Object.hasOwn(node.properties ?? {}, key);
            return leaves(described ? node.properties?.[key] : node.additionalProperties, definitions);
          });
          if (own.length === 0) extra.push(`${place}.${key}`);
          else kept.push([key, keep(own, inner, `${place}.${key}`)]);
        }
        return Object.fromEntries(kept);
      }
    } else if (nodes.length > 0) {
      return value;
    }
    extra.push(place);
    return undefined;
  };
  return keep(leaves(schema, definitions), value, 'body');
}

/** zod never returns a name `__proto__`, whatever the schema says, so such a name cannot be compared. */
const withoutProto = (_: string, value: unknown): unknown =>
  isRecord(value) ? Object.fromEntries(Object.entries(value).filter(([name]) => name !== '__proto__')) : value;

export interface CheckedAnswer {
  readonly status: number;
  /** The body as it is sent: only what the route describes. */
  readonly text: string | null;
  /** What does not match the description. Empty is as it should be. */
  readonly wrong: readonly string[];
}

/** Prepares the check of one route's answers, once. Throws when a schema cannot be described as JSON. */
export function answerChecker(route: Route): (answer: Answer) => CheckedAnswer {
  const described = new Map(
    Object.entries(route.answers).map(([status, { schema }]) => [
      Number(status),
      schema && { schema, json: z.toJSONSchema(schema, { io: 'output' }) },
    ]),
  );
  return ({ status, body }) => {
    const own = described.get(status);
    // without a description there is nothing that may be sent
    if (own === undefined) throw new AnswerMismatch(`the route does not describe an answer ${status}`);
    if (own === null) {
      return { status, text: null, wrong: body === undefined ? [] : ['body: this answer has none'] };
    }
    if (body === undefined) throw new AnswerMismatch(`the answer ${status} has no body`);
    // what the client will read: dates have become text, and undefined is gone
    const sent: unknown = JSON.parse(JSON.stringify(body));
    const wrong: string[] = [];
    const kept = describedOnly(own.json, sent, wrong);
    for (let index = 0; index < wrong.length; index++) wrong[index] = `${wrong[index] ?? ''}: not described`;
    const text = JSON.stringify(kept);
    const comparable: unknown = text.includes('"__proto__"') ? JSON.parse(text, withoutProto) : kept;
    const result = own.schema.safeParse(sent);
    if (!result.success) {
      wrong.push(...result.error.issues.map((issue) => `${['body', ...issue.path].join('.')}: ${issue.code}`));
    } else if (wrong.length === 0 && !isDeepStrictEqual(result.data, comparable)) {
      wrong.push('body: the schema changes the answer; a schema of an answer must only describe it');
    }
    return { status, text, wrong };
  };
}
