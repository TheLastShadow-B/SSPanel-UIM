import { ChoiceError, choose, type Chain } from './choose.ts';
import { lessStrict, lessStrictFor, type LessStrict } from './less-strict.ts';
import { mustPass } from './must-pass.ts';

/** What is wrong with the two lists that people write by hand: entries that are about no recording. */
export function faultsOfLists(
  all: readonly Chain[],
  { lenient = lessStrict, must = mustPass }: { lenient?: readonly LessStrict[]; must?: readonly string[] } = {},
): readonly string[] {
  const recordings = all.flatMap(({ steps }) => steps.map(({ recording }) => recording));
  const unused = lenient.filter(
    (entry) => !recordings.some((recording) => lessStrictFor(recording, lenient) === entry),
  );
  return [
    ...unused.map(
      ({ name, shows, answered }) =>
        `less-strict.ts: no recording needs the entry for ${name === undefined ? '' : `${name}, `}${shows}, answered ${answered}`,
    ),
    ...must.flatMap((text) => {
      try {
        choose(all, [text]);
        return [];
      } catch (error) {
        if (!(error instanceof ChoiceError)) throw error;
        return [`must-pass.ts: ${error.message}`];
      }
    }),
  ];
}
