import { customerOf, linkOfNobody, tokenOf, type Format } from '@panel/dataset';
import { host, request, subscribe, type Case, type CaseFile, type Json } from '../../case.ts';
import { smallProfile, themeNamed } from '../../subscriptions.ts';

const customer = customerOf(themeNamed('one-node'));
const token = tokenOf(customer);
const ok = subscribe(customer, 'clash');
const config = smallProfile('clash');
const formats: readonly Format[] = ['clash', 'stash', 'cmfa', 'calsh-hako', 'surge'];

const withHost = (name: string, about: string, header: string, shows = 'sub-host-wrong'): Case => ({
  name: `host-${name}`,
  about,
  shows: [shows],
  config,
  request: request('GET', ok.target, { headers: { Host: header } }),
});
const withSetting = (name: string, about: string, more: Readonly<Record<string, Json>>, header = host): Case => ({
  name,
  about,
  shows: ['sub-address'],
  config: { ...config, ...more },
  request: request('GET', ok.target, { headers: { Host: header } }),
});

const hosts: readonly Case[] = [
  withHost('right', 'the Host of the setting subUrl', host, 'sub-host-right'),
  withHost('other', 'another Host', 'other.example.com'),
  withHost('capitals', 'the Host in capitals', host.toUpperCase()),
  withHost('port', 'the Host with a port', `${host}:80`),
  withHost('port-of-https', 'the Host with the usual port of https', `${host}:443`),
  withHost('dot', 'the Host with a dot at the end', `${host}.`),
  withSetting(
    'address-of-its-own',
    'subUrl is another address, and the request goes there',
    {
      subUrl: 'https://sub.example.com',
    },
    'sub.example.com',
  ),
  withSetting('address-of-the-panel', 'subUrl is another address, and the request goes to the panel', {
    subUrl: 'https://sub.example.com',
  }),
  withSetting('address-with-http', 'subUrl begins with http', { subUrl: `http://${host}` }),
  withSetting('address-with-slash', 'subUrl ends with a slash', { subUrl: `https://${host}/` }),
  withSetting(
    'address-with-port',
    'subUrl has a port, and so has the Host',
    {
      subUrl: `https://${host}:8443`,
    },
    `${host}:8443`,
  ),
];

/** The first line of a Surge profile holds the address of the subscription, and it does not come from the request. */
const ownAddress: readonly Case[] = [
  {
    name: 'surge-address-of-its-own',
    about: 'subUrl is another address, which then stands in the profile',
    shows: ['sub-address-in-profile'],
    config: { subUrl: 'https://sub.example.com' },
    request: request('GET', `/sub/${token}/surge`, { headers: { Host: 'sub.example.com' } }),
  },
  {
    name: 'surge-token-capitals',
    about: 'the token comes in capitals, and stands in the profile as the database has it',
    shows: ['sub-address-in-profile'],
    request: subscribe(token.toUpperCase(), 'surge'),
  },
];

const names: readonly Case[] = [
  ...[
    ['json', 'a format of the old code that the route refuses', 'json'],
    ['clash-hako', 'the right spelling of calsh-hako', 'clash-hako'],
    ['capitals', 'a format in capitals', 'CLASH'],
    ['space', 'a space behind the format', 'clash%20'],
    ['ending', 'the format with the ending of a file', 'clash.txt'],
    ['encoded', 'a letter of the format is encoded', '%63lash'],
    ['zero', 'the number 0', '0'],
    ['chinese', 'a format in Chinese', '%E6%97%A0'],
    ['trojan', 'the name of a kind of node', 'trojan'],
  ].map(([name = '', about = '', format = '']) => ({
    name: `format-${name}`,
    about,
    shows: [name === 'json' ? 'sub-format-json' : 'sub-format-unknown'],
    config,
    request: subscribe(customer, format),
  })),
];

const path = (name: string, about: string, target: string, method = 'GET', shows = 'sub-path'): Case => ({
  name,
  about,
  shows: [shows],
  config,
  request: request(method, target),
});
const paths: readonly Case[] = [
  path('token-missing', 'no token', '/sub//clash', 'GET', 'sub-token-missing'),
  path('token-missing-slash', 'nothing behind /sub/', '/sub/', 'GET', 'sub-token-missing'),
  path('token-missing-all', 'nothing behind /sub', '/sub', 'GET', 'sub-token-missing'),
  path('format-missing', 'a token and no format', `/sub/${token}`, 'GET', 'sub-format-missing'),
  path('format-missing-slash', 'a token, a slash and no format', `/sub/${token}/`, 'GET', 'sub-format-missing'),
  path('path-longer', 'something behind the format', `/sub/${token}/clash/more`),
  path('path-query', 'a query, which nobody reads', `/sub/${token}/clash?token=another&flag=1`),
  path('path-two-slashes', 'two slashes in front of the format', `/sub/${token}//clash`),
  path('path-capitals', 'the path in capitals', `/SUB/${token}/clash`),
  path('trailing-slash', 'a slash at the end', `/sub/${token}/clash/`, 'GET', 'sub-trailing-slash'),
  path('head', 'HEAD', ok.target, 'HEAD', 'sub-head'),
  ...['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'PROBE'].map((method) =>
    path(`method-${method.toLowerCase()}`, `the method ${method}`, ok.target, method, 'sub-methods'),
  ),
];

const asToken = (name: string, about: string, written: number | string, shows: string): Case => ({
  name: `token-${name}`,
  about,
  shows: [shows],
  config,
  request: subscribe(written, 'clash'),
});
const tokens: readonly Case[] = [
  asToken('unknown', 'a token that nobody has', 'canary-sub-token-0', 'sub-token-unknown'),
  asToken('of-nobody', 'a token whose customer is gone', linkOfNobody, 'sub-token-of-nobody'),
  asToken('banned', 'the token of a banned customer', 21_001, 'sub-token-banned'),
  asToken('banned-administrator', 'the token of a banned administrator', 21_002, 'sub-token-banned'),
  asToken('banned-2', 'the token of a customer whose ban is the number 2', 21_003, 'sub-token-banned'),
  asToken('shadow-banned', 'the token of a shadow banned customer', 21_004, 'sub-token-other-marks'),
  asToken('inactive', 'the token of an inactive customer', 21_005, 'sub-token-other-marks'),
  asToken(
    'capitals',
    'a token in capitals: the database does not tell them apart',
    token.toUpperCase(),
    'sub-token-spelling',
  ),
  asToken(
    'accent',
    'a token with an accent: the database does not see it',
    token.replace('canary', 'c%C3%A4nary'),
    'sub-token-spelling',
  ),
  asToken('wide', 'a token with a wide letter', token.replace('canary', '%EF%BD%83anary'), 'sub-token-spelling'),
  asToken('space-behind', 'a space behind the token', `${token}%20`, 'sub-token-spelling'),
  asToken('space-before', 'a space in front of the token', `%20${token}`, 'sub-token-spelling'),
  asToken('half', 'the first half of a token', token.slice(0, 12), 'sub-token-unknown'),
  asToken('percent', 'a sign that stands for anything in a search', '%25', 'sub-token-unknown'),
  asToken('very-long', 'a token of 2,000 characters', 'a'.repeat(2000), 'sub-token-unknown'),
  asToken('zero', 'the number 0', '0', 'sub-token-unknown'),
  asToken(
    'cleaned-script',
    'a token and a script, which the cleaning takes away',
    `${token}%3Cscript%3Ealert(1)`,
    'sub-token-cleaned',
  ),
  asToken('cleaned-tag', 'a token and an open tag', `${token}%3Cscript%3E`, 'sub-token-cleaned'),
  asToken('cleaned-bold', 'a token and a harmless tag', `${token}%3Cb%3E`, 'sub-token-cleaned'),
  asToken('cleaned-inside', 'a tag inside the token', token.replace('sub', 's%3Cscript%3Eub'), 'sub-token-cleaned'),
  asToken(
    'cleaned-image',
    'a picture with a program in it',
    `${token}%3Cimg%20src=x%20onerror=alert(1)%3E`,
    'sub-token-cleaned',
  ),
  asToken(
    'cleaned-word',
    'a token and a word that the cleaning does not like',
    `${token}javascript:`,
    'sub-token-cleaned',
  ),
  asToken('cleaned-nothing', 'an open tag alone, which leaves nothing', '%3Cscript%3E', 'sub-token-cleaned'),
  asToken('quote', "a token and '", `${token}%27`, 'sub-token-odd'),
  asToken('double-quote', 'a token and "', `${token}%22`, 'sub-token-odd'),
  asToken('no-utf-8', 'a token and a byte that is no UTF-8', `${token}%FF`, 'sub-token-odd'),
  asToken(
    'encoded-twice',
    'a letter of the token is encoded twice',
    token.replace('canary', '%2563anary'),
    'sub-token-odd',
  ),
  asToken('encoded', 'a letter of the token is encoded', token.replace('canary', '%63anary'), 'sub-token-odd'),
  asToken(
    'encoded-slash',
    'an encoded slash behind the token, which counts as a slash',
    `${token}%2F`,
    'sub-token-odd',
  ),
  asToken('plus', 'a token and a plus', `${token}+`, 'sub-token-odd'),
  asToken('emoji', 'a token and an emoji', `${token}%F0%9F%98%80`, 'sub-token-odd'),
];

const switches: readonly Case[] = [
  ...formats.map((format) => ({
    name: `off-${format}`,
    about: `the setting Subscribe is off: ${format}`,
    shows: ['sub-off'],
    config: { ...smallProfile(format), Subscribe: false },
    request: subscribe(customer, format),
  })),
  {
    name: 'off-token-unknown',
    about: 'the setting Subscribe is off, and nobody has the token',
    shows: ['sub-off'],
    config: { Subscribe: false },
    request: subscribe('canary-sub-token-0', 'clash'),
  },
];

/** Who gets an answer at all: the address, the format, the token, the method, and the switch. */
export const access: CaseFile = {
  name: 'access',
  cases: () => [...hosts, ...ownAddress, ...names, ...paths, ...tokens, ...switches],
};
