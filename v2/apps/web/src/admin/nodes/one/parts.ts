import type { ReactNode } from 'react';
import { Connectivity } from './connectivity/connectivity.tsx';
import { Overview } from './overview/overview.tsx';
import type { PartName, PartProps } from './part.ts';
import { Settings } from './settings/settings.tsx';

interface Part {
  readonly name: PartName;
  readonly Part: (props: PartProps) => ReactNode;
  /** It shows something of the last 24 hours, so they are asked for while it is open. */
  readonly isAboutTheDay: boolean;
}

const overview: Part = { name: 'overview', Part: Overview, isAboutTheDay: true };

/** The parts of an open node, one line each. The first one is there when the address names none. */
export const parts: readonly [Part, ...Part[]] = [
  overview,
  { name: 'settings', Part: Settings, isAboutTheDay: false },
  { name: 'connectivity', Part: Connectivity, isAboutTheDay: true },
];
