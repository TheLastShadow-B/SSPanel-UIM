import { customerOf, themesOf, type Format, type Theme } from '@panel/dataset';
import { subscribe, type Case, type Json } from './case.ts';

type Settings = Readonly<Record<string, Json>>;

const example = {
  'proxy-groups': [{ name: 'Example', type: 'select', proxies: ['DIRECT'] }],
  rules: ['MATCH,Example'],
};

/**
 * A profile of a few lines in the place of the panel's own, which is ten thousand characters long. The names of the
 * nodes go into its first group. cmfa, calsh-hako and surge have fixed profiles that no setting changes.
 */
export const smallProfile = (format: Format): Settings => {
  const prefix = format === 'clash' ? 'Clash' : 'Stash';
  if (format !== 'clash' && format !== 'stash') return {};
  return {
    [`${prefix}_Config`]: { mode: 'rule' },
    [`${prefix}_Group_Indexes`]: [0],
    [`${prefix}_Group_Config`]: example,
  };
};

/** Settings of which one that is undefined is left out: the panel has its own value then. */
export const given = (settings: Readonly<Record<string, Json | undefined>>): Settings =>
  Object.fromEntries(Object.entries(settings).filter((entry): entry is [string, Json] => entry[1] !== undefined));

// The seed changes the nodes of one theme, and not what the themes are.
export const themes = themesOf(0);

export function themeNamed(name: string): Theme {
  const theme = themes.find((one) => one.name === name);
  if (!theme) throw new Error(`there is no theme ${name}`);
  return theme;
}

/** What the customer of a theme gets in this format. */
export const themeCase = (theme: Theme, format: Format, profile = smallProfile(format)): Case => ({
  name: theme.name,
  about: theme.about,
  shows: theme.shows.map((show) => `${format}-${show}`),
  config: { ...profile, ...theme.config },
  request: subscribe(customerOf(theme), format),
});

/** One recording for each theme that is about this format. */
export const themeCases = (format: Format): readonly Case[] =>
  themes.filter(({ formats }) => formats.includes(format)).map((theme) => themeCase(theme, format));
