import { exec } from '../../lib/exec.ts';
import { array, object, parseJson, string, type JsonObject } from '../../lib/json.ts';

/** What the server says about itself: apps/api/src/describe.ts, run as its own program. */
export interface Description {
  readonly features: readonly string[];
  readonly routes: readonly { readonly name: string; readonly answers: readonly string[] }[];
  readonly faults: readonly { readonly where: string; readonly fault: string }[];
  /** The generated OpenAPI document. Null when it could not be made; a fault says why. */
  readonly document: JsonObject | null;
}

export async function describeServer(): Promise<Description> {
  const { code, stdout, output } = await exec(process.execPath, ['apps/api/src/describe.ts']);
  if (code !== 0) throw new Error(`the server cannot describe itself: ${output.slice(-2000)}`);
  const all = object(parseJson(stdout), 'the description');
  return {
    features: array(all['features'], 'features').map((name) => string(name, 'a feature')),
    routes: array(all['routes'], 'routes').map((item) => {
      const route = object(item, 'a route');
      return {
        name: string(route['name'], 'name'),
        answers: array(route['answers'], 'answers').map((status) => string(status, 'a status')),
      };
    }),
    faults: array(all['faults'], 'faults').map((item) => {
      const fault = object(item, 'a fault');
      return { where: string(fault['where'], 'where'), fault: string(fault['fault'], 'fault') };
    }),
    document: all['document'] === null ? null : object(all['document'], 'document'),
  };
}
