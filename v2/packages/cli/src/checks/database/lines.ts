/** The lines that only one of two texts has, in the form of a patch: "-" for the first text, "+" for the second. */
export function compareLines(committed: string, fresh: string): string[] {
  if (committed === fresh) return [];
  // the name of the table is added to each line, because columns of different tables can be the same
  const named = (text: string): string[] => {
    let table = '';
    return text.split('\n').map((line) => {
      table = /^export interface (\w+)/.exec(line)?.[1] ?? table;
      return `${table} ${line.trim()}`;
    });
  };
  const [old, now] = [named(committed), named(fresh)];
  const [inOld, inNow] = [new Set(old), new Set(now)];
  const found = [
    ...old.filter((line) => !inNow.has(line)).map((line) => `- ${line}`),
    ...now.filter((line) => !inOld.has(line)).map((line) => `+ ${line}`),
  ];
  return found.length > 0 ? found : ['the lines are the same, but their order or number is not'];
}
