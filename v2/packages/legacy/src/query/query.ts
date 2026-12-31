/** What PHP makes of `key[]=a` or `key[x]=a`. The content of such an array is not kept, because nobody asks for it. */
export const phpArray: unique symbol = Symbol('a PHP array');

/** `$_GET`: what came with each name. */
export type PhpQuery = ReadonlyMap<string, string | typeof phpArray>;

/** urldecode(): a plus is a space, and a % without two digits behind it stays as it is. */
const decode = (text: string): string =>
  text
    .replaceAll('+', ' ')
    .replaceAll(/(?:%[0-9A-Fa-f]{2})+/g, (bytes) => Buffer.from(bytes.replaceAll('%', ''), 'hex').toString());

/** A name as php_register_variable_ex() reads it: up to a NUL, without spaces before it, and with _ for a space or a dot. */
function readName(text: string): { readonly name: string; readonly isArray: boolean } {
  const written = (text.split('\0', 1)[0] ?? '').replace(/^ +/, '');
  const bracket = written.indexOf('[');
  const name = (bracket === -1 ? written : written.slice(0, bracket)).replaceAll(/[ .]/g, '_');
  if (bracket === -1 || name === '') return { name, isArray: false };
  const rest = written.slice(bracket + 1);
  // a bracket that nothing closes is part of the name
  return rest.includes(']')
    ? { name, isArray: true }
    : { name: `${name}_${rest.replaceAll(/[ .[]/g, '_')}`, isArray: false };
}

/**
 * Reads the part of an address behind the `?` as PHP does. Of a name that is there twice, the last one counts. Bytes
 * that are no UTF-8 become U+FFFD here. PHP stops after 1000 names; this does not.
 */
export function phpQuery(query: string): PhpQuery {
  const values = new Map<string, string | typeof phpArray>();
  for (const part of query.split('&')) {
    const [, left = '', right = ''] = /^([^=]*)=?(.*)$/s.exec(part) ?? [];
    const { name, isArray } = readName(decode(left));
    if (name !== '') values.set(name, isArray ? phpArray : decode(right));
  }
  return values;
}
