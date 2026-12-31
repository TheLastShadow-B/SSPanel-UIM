import { isDeepStrictEqual } from 'node:util';
import { isObject, type JsonObject } from '../../lib/json.ts';

/** The parts of an OpenAPI document that are compared one by one: each operation, each component, the rest. */
export function partsOf(document: JsonObject): Map<string, unknown> {
  const parts = new Map<string, unknown>();
  for (const [key, value] of Object.entries(document)) {
    if ((key !== 'paths' && key !== 'components') || !isObject(value)) {
      parts.set(key, value);
      continue;
    }
    for (const [name, group] of Object.entries(value)) {
      const entries = isObject(group) ? Object.entries(group) : [];
      if (entries.length === 0) parts.set(`${key} ${name}`, group);
      for (const [inner, part] of entries) {
        parts.set(key === 'paths' ? `${inner.toUpperCase()} ${name}` : `${name} ${inner}`, part);
      }
    }
  }
  return parts;
}

/** The first place at which two values differ, such as responses.200.description. */
function placeOf(committed: unknown, generated: unknown): string {
  if (!isObject(committed) || !isObject(generated)) return '';
  for (const key of new Set([...Object.keys(committed), ...Object.keys(generated)])) {
    if (isDeepStrictEqual(committed[key], generated[key])) continue;
    const inner = placeOf(committed[key], generated[key]);
    return inner === '' ? key : `${key}.${inner}`;
  }
  return '';
}

/** Compares the committed description with the generated one. One line for each part that differs. */
export function compareDescriptions(
  committed: JsonObject,
  generated: JsonObject,
): { readonly total: number; readonly differences: readonly string[] } {
  const [old, now] = [partsOf(committed), partsOf(generated)];
  const names = new Set([...old.keys(), ...now.keys()]);
  const differences: string[] = [];
  for (const name of names) {
    if (!old.has(name)) differences.push(`${name} is not in openapi.json`);
    else if (!now.has(name)) differences.push(`${name} is in openapi.json, but the server does not have it`);
    else if (!isDeepStrictEqual(old.get(name), now.get(name))) {
      const place = placeOf(old.get(name), now.get(name));
      differences.push(`${name} differs from openapi.json${place === '' ? '' : ` at ${place}`}`);
    }
  }
  return { total: names.size, differences };
}
