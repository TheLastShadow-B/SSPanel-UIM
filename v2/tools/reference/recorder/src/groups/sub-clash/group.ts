import { customerOf } from '@panel/dataset';
import { subscribe, type Case, type CaseFile, type Group } from '../../case.ts';
import { given, smallProfile, themeCase, themeCases, themeNamed } from '../../subscriptions.ts';

/** With the profile that the panel comes with, which most cases leave out. */
const wholeProfile = (format: 'clash' | 'stash'): readonly Case[] =>
  ['each-kind', 'no-node'].map((name) => ({
    ...themeCase(themeNamed(name), format, {}),
    name: `whole-profile-${name}`,
    about: `${themeNamed(name).about}, in the profile that the panel comes with`,
    shows: [`${format}-whole-profile`],
  }));

const few = customerOf(themeNamed('entry-few'));
const group = (name: string): { name: string; type: string; proxies: string[] } => ({
  name,
  type: 'select',
  proxies: ['DIRECT'],
});
/** How the names of the nodes get into the groups of a profile, and what wins when both have the same part. */
const profiles = (format: 'clash' | 'stash'): readonly Case[] => {
  const prefix = format === 'clash' ? 'Clash' : 'Stash';
  const cases = [
    ['groups-none', 'the names of the nodes go into no group', { [`${prefix}_Group_Indexes`]: undefined }],
    [
      'groups-two',
      'the names of the nodes go into the first and the third group',
      {
        [`${prefix}_Group_Indexes`]: [0, 2],
        [`${prefix}_Group_Config`]: { 'proxy-groups': [group('One'), group('Two'), group('Three')] },
      },
    ],
    [
      'groups-missing',
      'the names of the nodes go into a group that is not there',
      { [`${prefix}_Group_Indexes`]: [2] },
    ],
    [
      'same-parts',
      'the profile has nodes and a mode in both of its parts',
      {
        [`${prefix}_Config`]: { proxies: [{ name: 'Of the profile' }], mode: 'rule', port: 7890 },
        [`${prefix}_Group_Config`]: { mode: 'global', 'proxy-groups': [group('One')] },
      },
    ],
  ] as const;
  return cases.map(([name, about, config]) => ({
    name: `profile-${name}`,
    about,
    shows: [`${format}-profile-${name}`],
    config: given({ ...smallProfile(format), ...config }),
    request: subscribe(few, format),
  }));
};

const clash: CaseFile = {
  name: 'clash',
  cases: () => [...themeCases('clash'), ...wholeProfile('clash'), ...profiles('clash')],
};
const stash: CaseFile = {
  name: 'stash',
  cases: () => [...themeCases('stash'), ...wholeProfile('stash'), ...profiles('stash')],
};
const cmfa: CaseFile = { name: 'cmfa', cases: () => themeCases('cmfa') };
const hako: CaseFile = { name: 'calsh-hako', cases: () => themeCases('calsh-hako') };

export const subClash: Group = { name: 'sub-clash', size: 'sub', files: [clash, stash, cmfa, hako] };
