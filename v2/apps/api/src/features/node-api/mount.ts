import { readSettings } from '@panel/db';
import { phpQuery, type PhpQuery } from '@panel/legacy';
import type { RawCall, RawHandler, RawMount, RawReply } from '../../routing/raw.ts';
import { refusal } from './guard.ts';
import { page } from './pages.ts';

/** What a handler of this interface gets. Who asks has been decided before. */
export interface NodeCall extends RawCall {
  /** What stands behind the `?`, as PHP reads it. */
  readonly query: PhpQuery;
}

export interface NodeRoute {
  readonly method: 'get' | 'post';
  /** Below /mod_mu. A parameter is a number: `{id}` stands for one digit or more. */
  readonly path: `/${string}`;
  readonly handle: (call: NodeCall) => Promise<RawReply> | RawReply;
}

const prefix = '/mod_mu';

/** Rows of a report for 50,000 customers are about 3 MB. */
const bodyLimit = 8 * 1024 * 1024;

const searchOf = ({ url }: Request): string => new URL(url).search.slice(1);

function pathOf({ url }: Request): string {
  const { pathname } = new URL(url);
  try {
    return decodeURIComponent(pathname);
  } catch {
    return pathname;
  }
}

/**
 * The interface for nodes. An address is looked for before anybody is asked who they are, so what is not there answers
 * 404, or 405 when it is there for another method, with a wrong key as well as with the right one. Neither is counted.
 */
export function nodeMount(routes: readonly NodeRoute[]): RawMount {
  const known = routes.map(({ method, path }) => ({
    method: method.toUpperCase(),
    address: new RegExp(`^${prefix}${path.replaceAll(/\{\w+\}/g, '[0-9]+')}$`),
  }));

  const otherwise: RawHandler = async ({ request, db }) => {
    const path = pathOf(request);
    const asked = request.method === 'HEAD' ? 'GET' : request.method;
    const here = known.filter(({ address }) => address.test(path));
    const status = here.length > 0 && here.every(({ method }) => method !== asked) ? 405 : 404;
    return page(status, (await readSettings(db, ['app_name'])).text('app_name', 'SSPanel-UIM'));
  };

  return {
    prefix,
    guardedBy: 'the node key, the name of the host, limits, and the address: refusal() in features/node-api/guard.ts',
    bodyLimit,
    routes: routes.map(({ method, path, handle }) => ({
      method,
      path,
      handle: async (call) => {
        if (Object.values(call.params).some((value) => !/^[0-9]+$/.test(value))) return otherwise(call);
        const query = phpQuery(searchOf(call.request));
        return (await refusal(call, query)) ?? handle({ ...call, query });
      },
    })),
    otherwise,
    failure: () => page(500),
  };
}
