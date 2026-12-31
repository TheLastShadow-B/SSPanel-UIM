/** The number of rows, without the heading, of the first Markdown table in this text. */
export function tableRows(text: string): number {
  const lines = text.split('\n').map((line) => line.trim());
  const rule = lines.findIndex((line) => /^\|(\s*:?-+:?\s*\|)+$/.test(line));
  if (rule === -1) throw new Error('there is no table in this file');
  const after = lines.slice(rule + 1);
  const end = after.findIndex((line) => !line.startsWith('|'));
  return end === -1 ? after.length : end;
}
