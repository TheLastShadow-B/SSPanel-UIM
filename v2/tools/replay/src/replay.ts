import { setTimeout as wait } from 'node:timers/promises';
import { checksum, isSize, makeDataset } from '@panel/dataset';
import type { Recording } from '@panel/recorder';
import type { Chain, Step } from './choose.ts';
import { compareAnswers } from './compare/answer.ts';
import type { Difference } from './compare/difference.ts';
import { compareRows } from './compare/rows.ts';
import { lessStrictFor, type LessStrict } from './less-strict.ts';
import { onlyNewTables } from './only-new.ts';
import { Bench, environmentOf } from './panel/bench.ts';
import { carryOver, PlaceError, type Places, type Settings } from './panel/places.ts';
import { ProgramError, runToEnd, Server } from './panel/program.ts';
import { send } from './panel/send.ts';

/** What is asked: the new panel, or the test server that stands in for it. */
export interface Subject {
  /** For the output, such as "the new panel". */
  readonly title: string;
  /** Only then its counts are those of the scoreboard. */
  readonly isNewPanel: boolean;
  /** Started as `node <server> <file of the clock>`, with its configuration in the environment. */
  readonly server: string;
  /** Started as `node <jobs> <file of the clock> <words of the job>`. */
  readonly jobs?: string;
  readonly places: Places;
  /** Settings that are added to the table `config` before anything starts. */
  readonly extraSettings?: readonly string[];
  readonly environment?: Readonly<Record<string, string>>;
}

export interface Outcome {
  readonly name: string;
  readonly about: string;
  /** None: the new panel did the same. */
  readonly differences: readonly Difference[];
  /** What else helps to understand it, such as an error in the log of the panel. */
  readonly remarks: readonly string[];
  /** It was compared less strictly; see less-strict.ts. */
  readonly lessStrict: boolean;
}

/** The configuration of the reference panel (tools/reference/config.php), where a recording does not say otherwise. */
const usual: Readonly<Record<string, string>> = {
  key: '"reference-cookie-key"',
  muKey: '"reference-node-key"',
  baseUrl: '"https://panel.example.com"',
  webAPIUrl: '"https://panel.example.com"',
  subUrl: '"https://panel.example.com"',
};

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** What the panel has to be started and set up with for a recording. */
function settingsFor({ zone, config, settings }: Recording, { places }: Subject): Settings {
  const all = carryOver(places, { ...usual, ...config, timeZone: JSON.stringify(zone) });
  return { keys: all.keys, settings: { ...all.settings, ...settings } };
}

/** One bench with the server that runs on it. It takes one chain of recordings after the other. */
class Worker {
  readonly #bench: Bench;
  readonly #subject: Subject;
  /** The configurations with which no server starts, so that each is tried only once by all workers. */
  readonly #refused: Map<string, ProgramError>;
  #server: Server | undefined;
  #startedWith = '';

  constructor(bench: Bench, subject: Subject, refused: Map<string, ProgramError>) {
    this.#bench = bench;
    this.#subject = subject;
    this.#refused = refused;
  }

  /** Whether the server that runs has the configuration for this chain. */
  suits({ steps: [first] }: Chain): boolean {
    try {
      return (
        first !== undefined && JSON.stringify(settingsFor(first.recording, this.#subject).keys) === this.#startedWith
      );
    } catch {
      return true; // it is not sent at all
    }
  }

  #environment(keys: Readonly<Record<string, string>>): Readonly<Record<string, string>> {
    return {
      PANEL_ENV: 'production',
      PANEL_HTTP_PORT: '0',
      PANEL_TRUSTED_PROXIES: '127.0.0.1',
      ...environmentOf(this.#bench),
      ...keys,
      ...this.#subject.environment,
    };
  }

  /** The panel reads its configuration once, when it starts. */
  async #serverWith(keys: Readonly<Record<string, string>>): Promise<Server> {
    const wanted = JSON.stringify(keys);
    if (this.#server?.runs && this.#startedWith === wanted) return this.#server;
    const refused = this.#refused.get(wanted);
    if (refused) throw refused;
    await this.#server?.stop();
    try {
      this.#server = await Server.start(this.#subject.server, [this.#bench.clockFile], this.#environment(keys));
    } catch (error) {
      if (error instanceof ProgramError) this.#refused.set(wanted, error);
      throw error;
    }
    this.#startedWith = wanted;
    return this.#server;
  }

  async stop(): Promise<void> {
    await this.#server?.stop();
  }

  async chain({ steps }: Chain): Promise<readonly Outcome[]> {
    await this.#bench.startOver();
    const outcomes: Outcome[] = [];
    let different: string | undefined;
    for (const step of steps) {
      const outcome = await this.#step(step);
      const follows = different !== undefined && outcome.differences.length > 0;
      if (step.counts) {
        const remark = `it starts from what ${different ?? ''} leaves, which is different already`;
        outcomes.push(follows ? { ...outcome, remarks: [...outcome.remarks, remark] } : outcome);
      }
      if (outcome.differences.length > 0) different ??= step.name;
    }
    return outcomes;
  }

  /** The entries of less-strict.ts are about the new panel. The test server does exactly what is recorded. */
  #lenient(recording: Recording): LessStrict | undefined {
    return this.#subject.isNewPanel ? lessStrictFor(recording) : undefined;
  }

  async #step({ name, recording: recorded }: Step): Promise<Outcome> {
    const lenient = this.#lenient(recorded);
    const isElse = lenient !== undefined && 'instead' in lenient && 'answer' in recorded;
    const recording = isElse ? { ...recorded, ...lenient.instead(recorded) } : recorded;
    const byKind = lenient !== undefined && 'status' in lenient ? lenient : undefined;
    const outcome = { name, about: recording.about, remarks: [], lessStrict: lenient !== undefined };
    try {
      const { keys, settings } = settingsFor(recording, this.#subject);
      this.#bench.setClock(recording.clock);
      await this.#bench.setSettings(settings);
      const { differences, remarks } =
        'job' in recording
          ? await this.#runJob(recording.job, recording.exitCode, keys)
          : await this.#ask(recording, keys, byKind?.status);
      const changes = (await this.#bench.changes()).filter(
        ({ table }) => !this.#subject.isNewPanel || !onlyNewTables.has(table),
      );
      const all = [...differences, ...(byKind?.rows === false ? [] : compareRows(recording.changes, changes))];
      const remark = 'it is compared with what less-strict.ts demands, which is not what the old panel did';
      return { ...outcome, differences: all, remarks: isElse && all.length > 0 ? [remark, ...remarks] : remarks };
    } catch (error) {
      if (!(error instanceof PlaceError) && !(error instanceof ProgramError)) throw error;
      return { ...outcome, differences: [{ part: 'setup', lines: [error.message] }] };
    }
  }

  async #ask(
    recording: Extract<Recording, { request: unknown }>,
    keys: Readonly<Record<string, string>>,
    accepted?: readonly [first: number, last: number],
  ): Promise<Pick<Outcome, 'differences' | 'remarks'>> {
    const { request, answer: old, client, times, waits = 0 } = recording;
    const server = await this.#serverWith(keys);
    server.takeErrors();
    // the test server does not count, so it needs no time to forget
    if (this.#subject.isNewPanel) await wait(waits * 1000);
    let differences: readonly Difference[] = [];
    let first = 0;
    for (let turn = 1; turn <= times; turn++) {
      let found: readonly Difference[];
      try {
        const now = await send(server.port, request, client);
        if (accepted) {
          const [from, to] = accepted;
          const right = from === to ? `${from}` : `one from ${from} to ${to}`;
          const line = `status: the old panel ${old.status}, the new one ${now.status}; ${right} would do`;
          found = now.status >= from && now.status <= to ? [] : [{ part: 'status', lines: [line] }];
        } else {
          found = compareAnswers(old, now);
        }
      } catch (error) {
        found = [
          {
            part: 'status',
            lines: [`status: the old panel ${old.status}, from the new one no answer: ${message(error)}`],
          },
        ];
      }
      if (found.length > 0 && differences.length === 0) [differences, first] = [found, turn];
    }
    const errors = differences.length > 0 ? server.takeErrors().slice(0, 3) : [];
    return {
      differences,
      remarks: [
        ...(times > 1 && first > 0
          ? [`it is sent ${times} times, and answer ${first} is the first that is different`]
          : []),
        ...errors.map((error) => `the panel's log: ${error}`),
      ],
    };
  }

  async #runJob(
    words: string,
    exitCode: number,
    keys: Readonly<Record<string, string>>,
  ): Promise<Pick<Outcome, 'differences' | 'remarks'>> {
    if (this.#subject.jobs === undefined) throw new PlaceError('the new panel has nothing yet that runs jobs');
    const args = [this.#bench.clockFile, ...words.split(' ')];
    const ended = await runToEnd(this.#subject.jobs, args, this.#environment(keys));
    if (ended.exitCode === exitCode) return { differences: [], remarks: [] };
    const line = `exit code: the old panel ${exitCode}, the new one ${ended.exitCode}`;
    return { differences: [{ part: 'exit code', lines: [line] }], remarks: [`it said: ${ended.said}`] };
  }
}

/** Seconds that a chain waits in all. */
const waitOf = ({ steps }: Chain): number => steps.reduce((sum, { recording: { waits = 0 } }) => sum + waits, 0);

/** Sends chains of recordings to a panel and says of each recording in what the panel is different. */
export async function replay(
  chains: readonly Chain[],
  subject: Subject,
  { workers = 4 }: { readonly workers?: number } = {},
): Promise<readonly Outcome[]> {
  const outcomes = new Map<Chain, readonly Outcome[]>();
  const refused = new Map<string, ProgramError>();
  for (const data of new Set(chains.map((chain) => JSON.stringify(chain.data)))) {
    // those that wait come first, so that all others are sent beside them
    const queue = chains.filter((chain) => JSON.stringify(chain.data) === data).sort((a, b) => waitOf(b) - waitOf(a));
    const [{ data: { seed, size, dataset: expected } } = { data: { seed: 0, size: '', dataset: '' } }] = queue;
    const dataset = isSize(size) ? makeDataset(seed, size) : undefined;
    if (!dataset || checksum(dataset) !== expected) {
      throw new Error(
        'tools/dataset makes other data now than the recordings start from; `panel check recordings` says more',
      );
    }
    const work = (): Promise<void> =>
      Bench.with(dataset, subject.extraSettings ?? [], async (bench) => {
        const worker = new Worker(bench, subject, refused);
        try {
          while (queue.length > 0) {
            // a server that is running is used for all that it can do, before another is started in its place
            const next = queue.splice(
              Math.max(
                0,
                queue.findIndex((chain) => worker.suits(chain)),
              ),
              1,
            );
            for (const chain of next) outcomes.set(chain, await worker.chain(chain));
          }
        } finally {
          await worker.stop();
        }
      });
    await Promise.all(Array.from({ length: Math.min(workers, queue.length) }, work));
  }
  return chains.flatMap((chain) => outcomes.get(chain) ?? []);
}
