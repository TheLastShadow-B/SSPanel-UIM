/** Checks an answer and gives it its type. It throws when the answer is not what was promised. */
export type Read<T> = (body: unknown) => T;

type Is<T> = (value: unknown) => value is T;

export const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const isText: Is<string> = (value) => typeof value === 'string';
export const isYesOrNo: Is<boolean> = (value) => typeof value === 'boolean';
export const isWhole: Is<number> = (value): value is number => Number.isSafeInteger(value);
/** Any number that JSON can hold, so also one above 2^53. */
export const isNumber: Is<number> = (value): value is number => typeof value === 'number';
/** One of these words and no other. */
export const isOneOf =
  <T extends string>(words: readonly T[]): Is<T> =>
  (value): value is T =>
    words.some((word) => word === value);
export function orNull<T>(is: Is<T>): Is<T | null> {
  return (value) => value === null || is(value);
}

/**
 * An object with these fields. It is written against a type of packages/contract, and does not compile while it lacks a
 * field of that type or checks one for something else. The schemas themselves would bring zod into the first page.
 */
export function isObject<T extends object>(fields: { readonly [Name in keyof T]-?: Is<T[Name]> }): Is<T> {
  return (value): value is T => {
    if (!isRecord(value)) return false;
    for (const name in fields) if (!fields[name](value[name])) return false;
    return true;
  };
}

/** Some of these, or none. */
export function isListOf<T>(is: Is<T>): Is<T[]> {
  return (value): value is T[] => Array.isArray(value) && value.every(is);
}

/** An answer of the form {"data": …}, as `single` in packages/contract describes it. */
export function readData<T>(is: Is<T>): Read<T> {
  return (body) => {
    if (isRecord(body) && is(body['data'])) return body['data'];
    throw new TypeError('the answer is not what the description of the API promises');
  };
}

/** A list of the form {"data": [ … ], "meta": …}, as `list` in packages/contract describes it. */
export function readList<T>(is: Is<T>): Read<readonly T[]> {
  return readData(isListOf(is));
}

/** For an answer without a body. */
export const readNothing: Read<void> = () => undefined;
