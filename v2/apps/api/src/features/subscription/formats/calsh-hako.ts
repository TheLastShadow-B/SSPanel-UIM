import { isPhpArray, phpAt, phpMapOf, phpValues, toPhpYaml, type PhpValue } from '@panel/legacy';
import type { Format } from '../format.ts';
import { readShipped } from '../profile.ts';
import { clashProxies } from './cmfa.ts';

const fixed = readShipped('calsh-hako');

/** A group for one region has the nodes with the region in their name. Without one it leads nowhere, never around the nodes. */
function withRegion(group: PhpValue, names: readonly string[]): PhpValue {
  const region = phpAt(group, 'filter');
  if (!isPhpArray(group) || typeof region !== 'string') return group;
  const found = names.filter((name) => name.includes(region));
  const filled = phpMapOf(group).set('proxies', found.length > 0 ? found : ['REJECT']);
  filled.delete('filter');
  return filled;
}

/** Clash for Apple's devices: a profile that needs little memory. The name is misspelt in every app that uses it. */
export const calshHako: Format = {
  name: 'calsh-hako',
  contentType: 'application/yaml',
  profile: 'clash',
  write: (subscription, profile) => {
    const proxies = clashProxies(subscription, profile);
    const names = phpValues(proxies).flatMap((proxy) => {
      const name = phpAt(proxy, 'name');
      return typeof name === 'string' ? [name] : [];
    });
    const config = phpMapOf(fixed).set('proxies', proxies);
    const groups = config.get('proxy-groups') ?? null;
    if (!isPhpArray(groups)) throw new TypeError('the profile calsh-hako of the program has no groups');
    return toPhpYaml(
      config.set(
        'proxy-groups',
        phpValues(groups).map((group) => withRegion(group, names)),
      ),
    );
  },
};
