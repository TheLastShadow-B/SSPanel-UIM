import { isPhpArray, phpMapOf, toPhpYaml, type PhpArrayValue } from '@panel/legacy';
import type { Format, Profile, Subscription } from '../format.ts';
import { readShipped } from '../profile.ts';
import { clashConfig } from './clash.ts';

/** The customer's nodes as Clash gets them. */
export function clashProxies(subscription: Subscription, profile: Profile): PhpArrayValue {
  const proxies = clashConfig(subscription, profile).get('proxies') ?? null;
  // the operator's groups can hold another list of this name, which then counts
  if (!isPhpArray(proxies)) throw new TypeError('the profile clash has something else than a list of proxies');
  return proxies;
}

const fixed = readShipped('cmfa');

/** Clash Meta for Android: a profile of its own, whose groups choose the nodes by themselves. */
export const cmfa: Format = {
  name: 'cmfa',
  contentType: 'application/yaml',
  profile: 'clash',
  write: (subscription, profile) => toPhpYaml(phpMapOf(fixed).set('proxies', clashProxies(subscription, profile))),
};
