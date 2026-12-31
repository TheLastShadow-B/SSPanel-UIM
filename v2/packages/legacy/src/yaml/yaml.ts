import { floatText } from '../float/float.ts';
import { intText, isIntKey, PhpFloat, readArray, textOf, type PhpValue } from '../value/value.ts';
import { Emitter, scalar, type Place, type Scalar } from './emitter.ts';
import { looksLikeAnotherType } from './scalar-type.ts';

/** y_write_string() in the yaml extension's emit.c. */
function stringScalar(value: string | Uint8Array): Scalar {
  const text = textOf(value);
  if (looksLikeAnotherType(text)) return scalar(text, 'double-quoted');
  return scalar(text, text.includes('\n') ? 'literal' : 'plain');
}

/** y_write_array() writes an int key like any int, so without quotes. */
const keyScalar = (key: string): Scalar => (isIntKey(key) ? scalar(key, 'plain') : stringScalar(key));

function scalarOf(value: null | boolean | number | bigint | string | Uint8Array | PhpFloat): Scalar {
  if (value === null) return scalar('~', 'plain');
  if (typeof value === 'boolean') return scalar(value ? 'true' : 'false', 'plain');
  if (typeof value === 'number' || typeof value === 'bigint') return scalar(intText(value), 'plain');
  // INF, -INF and NAN are written like that, although YAML calls them .inf and .nan
  if (value instanceof PhpFloat) return scalar(floatText(value.value, 'E'), 'plain');
  return stringScalar(value);
}

function write(emitter: Emitter, value: PhpValue, place: Place): void {
  if (value === null || typeof value !== 'object' || value instanceof PhpFloat || value instanceof Uint8Array) {
    emitter.scalar(scalarOf(value), place);
    return;
  }
  const array = readArray(value);
  if (!array.list) {
    const entries = array.entries.map(([key, item]) => [keyScalar(key), item] as const);
    emitter.blockMapping(entries, (item) => {
      write(emitter, item, { mapping: true, simpleKey: false });
    });
  } else if (array.list.length === 0) {
    emitter.emptySequence();
  } else {
    emitter.blockSequence(array.list, place, (item) => {
      write(emitter, item, { mapping: false, simpleKey: false });
    });
  }
}

/** yaml_emit($value, YAML_UTF8_ENCODING) with the extension's default settings, as the subscription files are written. */
export function toPhpYaml(value: PhpValue): string {
  const emitter = new Emitter();
  emitter.documentStart();
  write(emitter, value, { mapping: false, simpleKey: false });
  emitter.documentEnd();
  return emitter.text;
}
