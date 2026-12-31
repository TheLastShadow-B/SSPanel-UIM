import { resolve } from 'node:path';
import { ChoiceError } from '../choose.ts';
import { readPlaces, type Place } from '../panel/places.ts';
import type { Subject } from '../replay.ts';
import { faults } from './faults.ts';

/** How the settings are called in which the test server finds what the new panel has no place for. */
export const ownSetting = (old: string): string => `test server: ${old}`;

/**
 * The server that answers straight from the recordings and makes the recorded changes in the database. With it every
 * recording has to be identical, and with one of its faults exactly the one that the fault is about has to differ.
 */
export function testServer(fault?: string): Subject {
  if (fault !== undefined && !Object.hasOwn(faults, fault)) {
    throw new ChoiceError(`the test server has no fault "${fault}"; it has ${Object.keys(faults).join(', ')}`);
  }
  // what is a key of the start configuration comes in as one; everything else gets a setting of its own
  const places = [...readPlaces()].map(([old, place]): [string, Place] => [
    old,
    'key' in place ? place : { setting: ownSetting(old) },
  ]);
  const program = resolve(import.meta.dirname, 'main.ts');
  return {
    title: `the test server${fault === undefined ? '' : ` with the fault "${fault}"`}`,
    isNewPanel: false,
    server: program,
    jobs: program,
    places: new Map(places),
    extraSettings: places.flatMap(([, place]) => ('setting' in place ? [place.setting] : [])),
    environment: fault === undefined ? {} : { REPLAY_FAULT: fault },
  };
}
