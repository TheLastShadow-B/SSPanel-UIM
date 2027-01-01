import { expect, test } from 'vitest';
import type { Format, Profile, SubscribedNode } from '../format.ts';
import { customer } from '../testing.ts';
import { calshHako } from './calsh-hako.ts';
import { clash } from './clash.ts';
import { cmfa } from './cmfa.ts';

const node = (kind: number, name: string): SubscribedNode => ({ name, kind, server: 'node.example.com', settings: {} });
const nodes = [node(14, '香港 HK 01'), node(14, '日本 JP 01'), node(3, 'HK unknown')];
const own: Profile = {
  config: { mode: 'never seen' },
  groupIndexes: [0],
  groupConfig: { 'proxy-groups': [{ name: 'never seen' }] },
};
const write = (format: Format, profile = own): string => {
  if (format.profile === undefined) throw new TypeError(format.name);
  return format.write({ customer: customer(), nodes, link: 'unused' }, profile);
};
const proxiesOf = (text: string): string | undefined => /^proxies:\n(?:[- ] .*\n)+/m.exec(text)?.[0];

test('a profile that is fixed gets the nodes of Clash, and nothing else that the operator wrote', () => {
  const proxies = proxiesOf(write(clash));
  expect(proxies).toContain('香港 HK 01');
  for (const format of [cmfa, calshHako]) {
    for (let i = 0; i < 2; i++) {
      const text = write(format);
      expect(proxiesOf(text)).toBe(proxies);
      expect(text).not.toContain('never seen');
      expect(text).not.toContain('unknown');
    }
  }
});

test('a group for a region has the nodes with the region in their name, and leads nowhere when there is none', () => {
  const text = write(calshHako);
  expect(text).not.toContain('\n  filter:');
  expect(text).toContain('  proxies:\n  - 香港 HK 01\n');
  expect(text).toContain('  proxies:\n  - REJECT\n');
});

test('groups of the operator that hold a list of proxies replace the nodes, and anything else there fails', () => {
  expect(write(cmfa, { ...own, groupConfig: { proxies: [{ name: 'x' }] } })).toContain('proxies:\n- name: x\n');
  expect(() => write(cmfa, { ...own, groupConfig: { proxies: 'text' } })).toThrow('something else than a list');
  // one without a name is in no region, and costs the others nothing
  const some = write(calshHako, { ...own, groupConfig: { proxies: [{ type: 'direct' }, { name: 'HK x' }] } });
  expect(some).toContain('\nproxies:\n- type: direct\n- name: HK x\n');
  expect(some).toContain('  proxies:\n  - HK x\n');
});
