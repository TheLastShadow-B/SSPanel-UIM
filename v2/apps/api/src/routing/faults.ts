import { modules } from '@panel/contract';
import type { Feature } from './feature.ts';
import { answerChecker } from './answer.ts';
import type { Route } from './route.ts';

/** GET /api/v1/admin/nodes/{id} */
export const nameOf = (route: Pick<Route, 'method' | 'path'>): string => `${route.method.toUpperCase()} ${route.path}`;

function accessFault(access: unknown): string | undefined {
  if (access === 'public' || access === 'customer' || access === 'session') return undefined;
  if (typeof access !== 'object' || access === null) {
    return "has no access: name a module and a level, or 'public', 'customer' or 'session'";
  }
  const module: unknown = Reflect.get(access, 'module');
  if (typeof module !== 'string' || !Object.hasOwn(modules, module)) return 'names no module that exists';
  const levels: unknown = Reflect.get(modules, module);
  const level: unknown = Reflect.get(access, 'level');
  if (!Array.isArray(levels) || !levels.includes(level)) return `names no level that the module ${module} has`;
  return undefined;
}

/** What is wrong with one route. The types say most of it too, but types can be silenced. */
function routeFaults(route: Route): string[] {
  const faults: string[] = [];
  const wrong = accessFault(route.access);
  if (wrong !== undefined) faults.push(wrong);
  if (!route.path.startsWith('/api/v1/')) faults.push('is outside /api/v1/');
  const names = [...route.path.matchAll(/\{([^}]*)\}/g)].map(([, name = '']) => name).sort();
  const described = Object.keys(shapeOf(route.params)).sort();
  if (names.join() !== described.join()) faults.push('its params do not name the parameters of its path');
  if (route.body && (route.method === 'get' || route.method === 'delete')) faults.push('has a body that is never read');
  if (Object.keys(route.answers).length === 0) faults.push('describes no answer');
  for (const [status, { schema }] of Object.entries(route.answers)) {
    if (!/^[23]\d\d$/.test(status))
      faults.push(`describes ${status}, but failures are described for all routes at once`);
    if ((schema === null) !== (status === '204' || status.startsWith('3'))) {
      faults.push(`describes ${status} ${schema === null ? 'without' : 'with'} a body`);
    }
  }
  try {
    answerChecker(route);
  } catch {
    faults.push('has an answer that cannot be described as JSON');
  }
  return faults;
}

const shapeOf = (schema: unknown): object => {
  const shape: unknown = typeof schema === 'object' && schema !== null ? Reflect.get(schema, 'shape') : undefined;
  return typeof shape === 'object' && shape !== null ? shape : {};
};

/** Everything that is wrong with the way these features describe themselves. Empty is as it should be. */
export function faultsOf(features: readonly Feature[]): { readonly where: string; readonly fault: string }[] {
  const found: { where: string; fault: string }[] = [];
  const seen = new Set<string>();
  const once = (where: string): void => {
    if (seen.has(where)) found.push({ where, fault: 'is there twice' });
    seen.add(where);
  };
  for (const feature of features) {
    for (const route of feature.routes ?? []) {
      // the names of parameters make no difference to which address a request goes to
      once(nameOf(route).replaceAll(/\{[^}]*\}/g, '{}'));
      found.push(...routeFaults(route).map((fault) => ({ where: nameOf(route), fault })));
    }
    for (const mount of feature.raw ?? []) {
      once(mount.prefix);
      if (mount.prefix === '/api' || mount.prefix.startsWith('/api/')) {
        found.push({ where: mount.prefix, fault: 'is an address of the API, which has no raw routes' });
      }
      const guardedBy: unknown = mount.guardedBy;
      if (typeof guardedBy !== 'string' || guardedBy.trim() === '') {
        found.push({ where: mount.prefix, fault: 'does not say who can use it (guardedBy)' });
      }
    }
  }
  return found;
}
