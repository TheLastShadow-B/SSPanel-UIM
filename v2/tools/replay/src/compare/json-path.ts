interface Level {
  readonly list: boolean;
  index: number;
  name: string;
}

const write = ({ list, index, name }: Level): string => {
  if (list) return `[${index}]`;
  if (name === '') return '';
  return /^[\w-]+$/.test(name) ? `.${name}` : `["${name}"]`;
};

/**
 * The way to a character of a JSON text, such as `data[3].u`: to the value or the name that it belongs to, or, when it
 * is a sign between values, to the list or object around them. Empty: the whole text.
 */
export function jsonPath(text: string, at: number): string {
  const levels: Level[] = [];
  // a text, a number or word, or a sign; the blanks before it belong to it
  const tokens = /\s*("(?:[^"\\]|\\.)*"?|[^\s"[\]{},:]+|[[\]{},:])/gsy;
  let named = true;
  for (const { index, 0: whole, 1: token = '' } of text.matchAll(tokens)) {
    const level = levels.at(-1);
    const isLast = index + whole.length > at;
    if (token.startsWith('"') && level && !level.list && !named) {
      level.name = token.replaceAll(/^"|"$/g, '');
      named = true;
    }
    if (/^[\]},]$/.test(token)) {
      // where one number ends the other may go on: 1, and 10,
      if (isLast && /[\w.]/.test(text.charAt(at - 1))) break;
      if (isLast || token !== ',') levels.pop();
      else if (level) {
        level.index++;
        level.name = '';
        named = false;
      }
    }
    if (isLast) break;
    if (token === '{' || token === '[') {
      levels.push({ list: token === '[', index: 0, name: '' });
      named = false;
    }
  }
  return levels.map(write).join('').replace(/^\./, '');
}
