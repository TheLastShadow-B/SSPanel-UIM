import { customerOf, peopleOf, type Format } from '@panel/dataset';
import { subscribe, type Case, type CaseFile } from '../../case.ts';
import { given, smallProfile, themeNamed } from '../../subscriptions.ts';

const formats: readonly Format[] = ['clash', 'stash', 'surge'];
// the seed changes the last of them alone, and those are in headers.ts
const people = peopleOf(0);
const sees = (name: string): ReturnType<typeof peopleOf> => {
  const { number } = themeNamed(name);
  return people.filter(({ theme }) => theme === number);
};

/** The same nodes for customers of other levels and groups. */
const levels: CaseFile = {
  name: 'levels',
  cases: () =>
    sees('levels').map(({ number, note }) => ({
      name: `customer-${number}`,
      about: note,
      shows: [note.startsWith('administrator') ? 'sub-administrator' : 'sub-level-and-group'],
      config: smallProfile('clash'),
      request: subscribe(number, 'clash'),
    })),
};

/** The same nodes for customers with other passwords, ports and methods. */
const credentials: CaseFile = {
  name: 'credentials',
  cases: () =>
    formats.flatMap((format) =>
      sees('credentials').map(({ number, note }) => ({
        name: `${format}-${number}`,
        about: `${format}: ${note}`,
        shows: [`${format}-customer-credentials`],
        config: smallProfile(format),
        request: subscribe(number, format),
      })),
    ),
};

const few = themeNamed('entry-few');
const addresses = themeNamed('addresses');
const domains = { '1': 'one.example.com', '2': 'two.example.com', '255': 'last.example.com' };
const settings: readonly (readonly [name: string, about: string, config: Parameters<typeof given>[0]])[] = [
  [
    'off',
    'no shared address and no groups, as the panel comes',
    { entry_shared_domain: undefined, entry_group_domains: undefined },
  ],
  ['no-shared-address', 'groups without a shared address', { entry_shared_domain: undefined }],
  ['shared-address-space', 'the shared address is a space', { entry_shared_domain: ' ' }],
  ['shared-address-number', 'the shared address is a number', { entry_shared_domain: 5 }],
  ['shared-address-spaces', 'spaces around the shared address', { entry_shared_domain: ' entry.example.com ' }],
  ['no-groups', 'a shared address without groups', { entry_group_domains: undefined }],
  ['groups-text', 'a text where the groups belong', { entry_group_domains: 'one.example.com' }],
  [
    'groups-list',
    'the groups as a list: they count from 1',
    { entry_group_domains: ['one.example.com', 'two.example.com'] },
  ],
  ['groups-list-of-one', 'one group', { entry_group_domains: ['one.example.com'] }],
  [
    'groups-list-with-gaps',
    'a list with an empty and a wrong entry',
    { entry_group_domains: ['', 'two.example.com', 5, ' ', null] },
  ],
  [
    'groups-numbers',
    'groups with numbers that no customer can have',
    {
      entry_group_domains: {
        '0': 'zero.example.com',
        '-1': 'below.example.com',
        '256': 'above.example.com',
        '7': 'seven.example.com',
      },
    },
  ],
  ['groups-names', 'groups with names', { entry_group_domains: { one: 'one.example.com', '2': 'two.example.com' } }],
  [
    'groups-keys',
    'groups with keys that hold a number and are none: only 2 is a group',
    {
      entry_group_domains: {
        '2': 'two.example.com',
        x1: 'letter-before.example.com',
        '1x': 'letter-behind.example.com',
        '01': 'zero-before.example.com',
        '1.0': 'fraction.example.com',
      },
    },
  ],
  ['groups-none-good', 'groups that are all wrong', { entry_group_domains: { '1': '', '2': 5 } }],
  ['groups-spaces', 'spaces around the address of a group', { entry_group_domains: { '1': ' one.example.com ' } }],
];

/** Which address of the entry group a customer gets, and with which settings any. */
const entry: CaseFile = {
  name: 'entry-groups',
  cases: (): readonly Case[] => [
    ...sees('entry-few').map(({ number, note }) => ({
      name: `customer-${number}`,
      about: note,
      shows: ['sub-entry-customer'],
      config: { ...smallProfile('clash'), ...few.config },
      request: subscribe(number, 'clash'),
    })),
    ...settings.map(([name, about, config]) => ({
      name,
      about,
      shows: ['sub-entry-settings'],
      config: given({
        ...smallProfile('clash'),
        entry_shared_domain: 'entry.example.com',
        entry_group_domains: domains,
        ...config,
      }),
      request: subscribe(customerOf(few), 'clash'),
    })),
    {
      name: 'no-address-at-all',
      about: 'groups without a shared address, and a node whose address is empty: it stays empty',
      shows: ['sub-entry-settings'],
      config: { ...smallProfile('clash'), entry_group_domains: domains },
      request: subscribe(customerOf(addresses), 'clash'),
    },
  ],
};

export const customers: readonly CaseFile[] = [levels, credentials, entry];
