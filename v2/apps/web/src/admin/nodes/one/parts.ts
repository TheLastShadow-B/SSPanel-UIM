import type { ReactNode } from 'react';
import { Connectivity } from './connectivity/connectivity.tsx';
import { Overview } from './overview/overview.tsx';
import type { PartName, PartProps, QuestionName } from './part.ts';
import { Settings } from './settings/settings.tsx';

interface Part {
  readonly name: PartName;
  readonly Part: (props: PartProps) => ReactNode;
  /** Whose answers it shows. The sentence about old values is about these, and about no others. */
  readonly shows: readonly QuestionName[];
}

const overview: Part = { name: 'overview', Part: Overview, shows: ['whole', 'connectivity'] };

/** The parts of an open node, one line each. The first one is there when the address names none. */
export const parts: readonly [Part, ...Part[]] = [
  overview,
  { name: 'settings', Part: Settings, shows: ['whole'] },
  { name: 'connectivity', Part: Connectivity, shows: ['connectivity'] },
];
