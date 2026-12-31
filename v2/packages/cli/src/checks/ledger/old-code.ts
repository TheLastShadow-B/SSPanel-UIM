import { array, object, parseJson, string } from '../../lib/json.ts';

/** Something the old panel has, and where: a path, with a line where one line holds it. */
export interface Thing {
  readonly key: string;
  readonly at: string;
  /** It stands in a comment, so it is not in use. */
  readonly commentedOut?: boolean;
}

const lineAt = (text: string, index: number): number => text.slice(0, index).split('\n').length;

/**
 * Reads app/routes.php: every route with the prefixes of the groups around it. Lines of code that are
 * commented out are read as well, and marked.
 */
export function readRoutes(path: string, source: string): Thing[] {
  const commented = new Set<number>();
  const text = source
    .split('\n')
    .map((line, index) => {
      const code = /^\s*\/\/\s*([$}].*)$/.exec(line)?.[1];
      if (code === undefined) return line;
      commented.add(index + 1);
      return code;
    })
    .join('\n');

  const things: Thing[] = [];
  const groups: { prefix: string; depth: number }[] = [];
  let depth = 0;
  let call: { method: string; line: number } | undefined;
  // comments, texts in quotes, calls that define a route or a group, and braces: nothing else matters here
  const parts =
    /\/\/.*|\/\*[\s\S]*?\*\/|'((?:[^'\\]|\\.)*)'|->(get|post|put|delete|patch|options|any|map|redirect|group)\(|[{}]/g;
  for (const part of text.matchAll(parts)) {
    const [all, quoted, method] = part;
    if (method !== undefined) {
      const line = lineAt(text, part.index);
      if (method === 'map' || method === 'redirect') throw new Error(`${path}:${line}: cannot read ->${method}()`);
      call = { method, line };
    } else if (quoted !== undefined && call) {
      if (call.method === 'group') groups.push({ prefix: quoted, depth });
      else {
        const address = groups.map(({ prefix }) => prefix).join('') + quoted;
        const thing = { key: `${call.method.toUpperCase()} ${address}`, at: `${path}:${call.line}` };
        things.push(commented.has(call.line) ? { ...thing, commentedOut: true } : thing);
      }
      call = undefined;
    } else if (all === '{') depth++;
    else if (all === '}') {
      depth--;
      if (groups.at(-1)?.depth === depth) groups.pop();
    }
  }
  if (depth !== 0 || groups.length > 0 || call) throw new Error(`${path}: the braces do not match`);
  return things;
}

/** Reads config/settings.json. */
export function readSettings(path: string, source: string): Thing[] {
  const names = array(parseJson(source), path).map((item) => string(object(item, path)['item'], `an item in ${path}`));
  const lines = [...source.matchAll(/^\s*"item":/gm)].map(({ index, 0: all }) => lineAt(source, index + all.length));
  if (lines.length !== names.length) throw new Error(`${path}: ${names.length} settings on ${lines.length} lines`);
  return names.map((key, index) => ({ key, at: `${path}:${lines[index] ?? 0}` }));
}

/** Reads config/.config.example.php: every key that is given a value. */
export const readConfig = (path: string, source: string): Thing[] =>
  [...source.matchAll(/^[ \t]*\$_ENV\['([^']+)'\]\s*=(?!=)/gm)].map(({ index, 1: key = '' }) => ({
    key,
    at: `${path}:${lineAt(source, index)}`,
  }));

/** Reads one file of src/Command: the command, and its sub-commands if it picks a method by its argument. */
export function readCommand(path: string, source: string): { command?: Thing; subcommands: Thing[] } {
  const name = /^(?:final |readonly )*class (\w+) extends Command\b/m.exec(source)?.[1];
  if (name === undefined) return { subcommands: [] };
  const methods = source.includes('$this->$methodName()')
    ? [...source.matchAll(/^\s*public (?:static )?function (\w+)\(/gm)]
    : [];
  return {
    command: { key: name, at: path },
    subcommands: methods
      .map(({ index, 0: all, 1: method = '' }) => ({ method, line: lineAt(source, index + all.length) }))
      .filter(({ method }) => method !== 'boot' && !method.startsWith('__'))
      .map(({ method, line }) => ({ key: `${name} ${method}`, at: `${path}:${line}` })),
  };
}

const lastPart = (name: string): string => name.slice(name.lastIndexOf('\\') + 1);

/** Reads src/Command/Cron.php: every method of a service that a line of its own calls. */
export function readJobs(path: string, source: string): Thing[] {
  const services = new Map<string, string>();
  for (const [, name = '', alias] of source.matchAll(/^use ([\w\\]+)(?: as (\w+))?;/gm)) {
    services.set(alias ?? lastPart(name), lastPart(name));
  }
  const service = (name: string): string => services.get(name) ?? lastPart(name);
  const variables = new Map<string, string>();
  for (const [, variable = '', name = ''] of source.matchAll(/\$(\w+) = new ([\w\\]+)\(/g)) {
    variables.set(variable, service(name));
  }
  const things: Thing[] = [];
  const calls = /^[ \t]*(?:\$(\w+)->|([\w\\]+)::|\(new ([\w\\]+)\(\)\)->)(\w+)\([^\n]*\);[ \t]*$/gm;
  for (const { index, 1: variable, 2: named, 3: created, 4: method = '' } of source.matchAll(calls)) {
    const line = lineAt(source, index);
    const owner = variable === undefined ? service(named ?? created ?? '') : variables.get(variable);
    if (owner === undefined) throw new Error(`${path}:${line}: cannot tell what $${variable ?? ''} is`);
    things.push({ key: `${owner}::${method}`, at: `${path}:${line}` });
  }
  return things;
}

/** Sorts the templates into mails, the pieces mails share, and pages. A page outside the theme keeps its whole path. */
export function readTemplates(files: readonly string[]): { email: Thing[]; 'email-part': Thing[]; page: Thing[] } {
  const found: ReturnType<typeof readTemplates> = { email: [], 'email-part': [], page: [] };
  for (const at of files.filter((file) => file.endsWith('.tpl'))) {
    const [, part, mail] = /^resources\/email\/(?:components\/(.+)|(.+))$/.exec(at) ?? [];
    if (part !== undefined) found['email-part'].push({ key: part, at });
    else if (mail !== undefined) found.email.push({ key: mail, at });
    else found.page.push({ key: at.replace(/^resources\/views\/cafe\//, ''), at });
  }
  return found;
}
