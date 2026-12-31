import { checkNames } from '../runner/registry.ts';
import { commit, lastResult } from '../runner/results.ts';
import { rows } from '../scoreboard/rows.ts';

/** `panel status`: what the data files and the last results in this slot say. It runs no check. */
export function status(): number {
  const lines = rows.map(({ title, read }): [string, string] => [title, read ? read() : 'not built yet']);

  const now = commit();
  const names = checkNames();
  const current = names.map((name) => lastResult(name)).filter((result) => result?.commit === now);
  const passed = current.filter((result) => result?.state === 'passed').length;
  const changed = now.endsWith('-dirty') ? ', files may have changed since' : '';
  lines.push([
    'checks passed',
    current.length === 0
      ? 'not run at this commit; run `panel check`'
      : `${passed}/${names.length}${current.length < names.length ? `, ${names.length - current.length} not run at this commit` : ''}${changed}`,
  ]);

  console.log(`commit ${now}`);
  for (const [title, value] of lines) console.log(`${title.padEnd(32)} ${value}`);
  return 0;
}
