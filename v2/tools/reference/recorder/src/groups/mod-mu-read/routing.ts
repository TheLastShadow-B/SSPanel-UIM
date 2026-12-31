import { ask, key, request, type CaseFile } from '../../case.ts';
import { routing as routingOf } from '../routing.ts';

export const routing: CaseFile = {
  name: 'routing',
  cases: () => [
    ...routingOf({ name: 'ping', path: '/func/ping', methods: ['GET'] }),
    ...routingOf({ name: 'detect-rules', path: '/func/detect_rules', methods: ['GET'] }),
    ...routingOf({ name: 'node-info', path: '/nodes/1/info', methods: ['GET'] }),
    ...routingOf({ name: 'users', path: '/users', query: 'node_id=1', methods: ['GET'] }),
    ...routingOf({ name: 'probe', path: '/nodes/1/tcp-probe', methods: ['GET', 'POST'] }),
    {
      name: 'head-no-key',
      about: 'HEAD without a key',
      shows: ['head', 'key-missing'],
      request: request('HEAD', '/mod_mu/func/ping'),
    },
    {
      name: 'method-no-key',
      about: 'a wrong method without a key',
      shows: ['method-wrong'],
      request: request('PUT', '/mod_mu/func/ping'),
    },
    {
      name: 'method-small',
      about: 'a method in small letters',
      shows: ['method-unknown'],
      request: request('get', `/mod_mu/func/ping?key=${key}`),
    },
    { name: 'unknown', about: 'an address that is not there', request: ask('/func/unknown') },
    {
      name: 'unknown-no-key',
      about: 'an address that is not there, without a key',
      request: request('GET', '/mod_mu/func/unknown'),
    },
    { name: 'nothing', about: 'nothing after /mod_mu', request: request('GET', `/mod_mu?key=${key}`) },
    { name: 'capitals', about: 'the address in capitals', request: ask('/FUNC/PING') },
    { name: 'encoded', about: 'a letter of the address written as %67', request: ask('/func/pin%67') },
    { name: 'double-slash', about: 'two slashes', request: ask('//func/ping') },
  ],
};
