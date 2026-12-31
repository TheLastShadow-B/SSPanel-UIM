import { key, request, type Case } from '../case.ts';

interface Route {
  readonly name: string;
  readonly path: string;
  readonly query?: string;
  readonly methods: readonly string[];
}

/** How a route answers when the method or the address is not quite the right one. */
export function routing({ name, path, query = '', methods }: Route): readonly Case[] {
  const send = (method: string, end = ''): NonNullable<Case['request']> =>
    request(method, `/mod_mu${path}${end}?key=${key}${query && `&${query}`}`);
  const wrong = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'].filter((method) => !methods.includes(method));
  return [
    { name: `${name}-head`, about: 'HEAD', shows: ['head'], request: send('HEAD') },
    {
      name: `${name}-slash`,
      about: 'a slash at the end',
      shows: ['trailing-slash'],
      request: send(methods[0] ?? 'GET', '/'),
    },
    ...wrong.map((method) => ({
      name: `${name}-${method.toLowerCase()}`,
      about: `${method}, which this route does not have`,
      shows: ['method-wrong'],
      request: send(method),
    })),
    {
      name: `${name}-unknown-method`,
      about: 'a method that nobody knows',
      shows: ['method-unknown'],
      request: send('PROBE'),
    },
  ];
}
