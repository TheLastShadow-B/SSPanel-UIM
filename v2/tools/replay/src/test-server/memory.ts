import type { Config } from '@panel/api/src/config/config.ts';
import type { Recording } from '@panel/recorder';
import type { Chain, Step } from '../choose.ts';

/** What a program can see of the state that a recording has to be made in. It is never told which recording it is. */
export interface Seen {
  /** The checksum of the dataset that the database was filled with. */
  readonly data: string;
  /** What is asked: the request in full with the address of the client, or the words of the job. */
  readonly doing: string;
  readonly clock: number;
  readonly zone: string;
  /** Of the old configuration: every key that has a place in the start configuration, and others that were set. */
  readonly config: Readonly<Record<string, string>>;
  /** The settings of the table `config` that are not as in the dataset. null: there is no such row. */
  readonly settings: Readonly<Record<string, string | null>>;
}

/** What the program answered last, as it noted it in Redis: every recording that fitted, and how often it was asked. */
export interface Last {
  readonly names: readonly string[];
  readonly count: number;
}

const sorted = <T>(values: Readonly<Record<string, T>>): Readonly<Record<string, T>> =>
  Object.fromEntries(Object.entries(values).sort(([a], [b]) => (a < b ? -1 : 1)));

/** The old names of what the new panel reads at its start, with the values that it understood. */
export const configOf = (config: Config): Readonly<Record<string, string>> => ({
  key: JSON.stringify(config.key),
  muKey: JSON.stringify(config.nodeApi.key ?? null),
  baseUrl: JSON.stringify(config.baseUrl),
  webAPI: JSON.stringify(config.nodeApi.enabled),
  webAPIUrl: JSON.stringify(config.nodeApi.url),
  subUrl: JSON.stringify(config.subUrl),
});

const usual: Readonly<Record<string, string>> = {
  key: '"reference-cookie-key"',
  muKey: '"reference-node-key"',
  baseUrl: '"https://panel.example.com"',
  webAPI: 'true',
  webAPIUrl: '"https://panel.example.com"',
  subUrl: '"https://panel.example.com"',
};

export const describeRequest = (
  { method, target, headers, body }: Extract<Recording, { request: unknown }>['request'],
  client: string,
): string =>
  JSON.stringify([
    // the recorder sent every method in capitals
    method.toUpperCase(),
    target,
    headers.map(({ name, value }) => [name, value]),
    body.toString('base64'),
    client,
  ]);

const doingOf = (recording: Recording): string =>
  'job' in recording ? recording.job : describeRequest(recording.request, recording.client);

const write = ({ data, doing, clock, zone, config, settings }: Seen): string =>
  JSON.stringify([data, doing, clock, zone, sorted(config), sorted(settings)]);

const seenIn = (recording: Recording, data: string): Seen => ({
  data,
  doing: doingOf(recording),
  clock: recording.clock,
  zone: recording.zone,
  config: { ...usual, ...recording.config },
  settings: recording.settings,
});

const textOf = (part: number | string | Readonly<Record<string, string | null>>): string =>
  JSON.stringify(typeof part === 'object' ? sorted(part) : part);

const groupPart = (name: string): string => name.slice(0, name.indexOf('/') + 1);

/** All recordings, to be found by the state that a program sees. */
export class Memory {
  readonly #bySeen = new Map<string, Step[]>();
  readonly #times = new Map<string, number>();
  readonly #states: readonly Seen[];

  constructor(chains: readonly Chain[]) {
    const all = chains.flatMap(({ data, steps }) =>
      steps.map((step) => ({ step, seen: seenIn(step.recording, data.dataset) })),
    );
    for (const { step, seen } of all) {
      const key = write(seen);
      this.#bySeen.set(key, [...(this.#bySeen.get(key) ?? []), step]);
      this.#times.set(step.name, step.recording.times);
    }
    this.#states = all.map(({ seen }) => seen);
  }

  /** The recordings that fit what is seen and what was asked before, and how often they are asked with this one. */
  find(seen: Seen, last: Last | undefined): { readonly steps: readonly Step[]; readonly count: number } {
    const steps = this.#bySeen.get(write(seen)) ?? [];
    const again = steps.filter(({ name, recording }) => last?.names.includes(name) && last.count < recording.times);
    if (again.length > 0 && last) return { steps: again, count: last.count + 1 };
    const fresh = steps.filter(({ name, recording: { after } }) => {
      if (after === undefined) return last === undefined;
      const before = groupPart(name) + after;
      return last?.names.includes(before) && last.count === this.#times.get(before);
    });
    return { steps: fresh, count: 1 };
  }

  /** For a person: which part of the state fits no recording. */
  explain(seen: Seen, last: Last | undefined): string {
    const same = this.#states.filter(({ doing }) => doing === seen.doing);
    if (same.length === 0) return `no recording asks this: ${seen.doing.slice(0, 300)}`;
    const wrong = (['data', 'clock', 'zone', 'config', 'settings'] as const).filter(
      (part) => !same.some((one) => textOf(one[part]) === textOf(seen[part])),
    );
    const state = JSON.stringify({ ...seen, doing: undefined, last });
    return `no recording of this request fits the ${wrong.join(', ') || 'state as a whole, or what was asked before'}: ${state}`;
  }
}
