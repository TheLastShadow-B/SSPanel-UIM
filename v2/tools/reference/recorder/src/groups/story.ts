import type { Case } from '../case.ts';

type Part = Omit<Case, 'name' | 'about' | 'follows'>;

/** Requests one after the other, which start with nothing counted. `every` holds for each that does not say otherwise. */
export const story = (
  name: string,
  config: Case['config'],
  every: Part,
  parts: readonly (readonly [about: string, part: Part])[],
): readonly Case[] =>
  parts.map(([about, part], index) => ({
    name: `${name}-${index + 1}`,
    about,
    ...(index === 0 ? { config: config ?? {} } : { follows: true }),
    ...every,
    ...part,
  }));
