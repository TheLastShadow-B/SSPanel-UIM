import { setTimeout as wait } from 'node:timers/promises';
import { moment, zones } from '@panel/dataset';
import type { Dataset } from '@panel/db/tools';
import type { Case, CaseFile } from './case.ts';
import { changedTables, differences, type PanelDatabase, type State } from './database.ts';
import type { Panel } from './panel.ts';
import type { Answer, Change, Recording } from './recording.ts';
import { required } from './required.ts';

const same = (a: Answer, b: Answer): boolean =>
  a.status === b.status && JSON.stringify(a.headers) === JSON.stringify(b.headers) && a.body.equals(b.body);

/** The rate limits count for a minute of real time; what is sent more than once has to fit into it. */
const longest = 50_000;

/** A recording is only worth something if no clock moved while it was made. */
export async function checkClock(panel: Panel, database: PanelDatabase): Promise<void> {
  panel.setClock(moment);
  const before = await database.now();
  await wait(1100);
  const after = await database.now();
  if (before !== String(moment) || after !== before) {
    throw new Error('the clock of the reference panel does not stand still');
  }
}

/** What a recording says about how it is made; the rest is what the old panel did. */
export type Planned = Pick<
  Recording,
  'name' | 'about' | 'clock' | 'zone' | 'config' | 'settings' | 'after' | 'waits' | 'client' | 'times' | 'shows'
>;

const plan = (file: string, one: Case, last?: string): Planned => {
  const {
    name,
    about,
    shows = [],
    clock = moment,
    zone = 'Asia/Shanghai',
    config = {},
    settings = {},
    waits,
    times = 1,
  } = one;
  return {
    name: `${file}/${name}`,
    about,
    shows,
    clock,
    zone,
    config: Object.fromEntries(Object.entries(config).map(([key, value]) => [key, JSON.stringify(value)])),
    settings,
    ...(one.follows && last !== undefined && { after: `${file}/${last}` }),
    ...(waits !== undefined && { waits }),
    client: one.job === undefined ? (one.client ?? '127.0.0.1') : '',
    times,
  };
};

/** What follows another starts from all that the other left, its settings included. */
const whole = (file: string, one: Case, last?: Case): Case => {
  if (!one.follows) return one;
  if (!last) throw new Error(`${file}/${one.name} follows nothing`);
  return { ...inherited(last), ...one };
};

/** With what the case asks: the words of a job, or a request, which may be made from an earlier answer of the file. */
export type PlannedRecording = Planned & Pick<Case, 'job' | 'request' | 'counts'>;

/** The recordings that a file of cases stands for, as far as that is known without making them. */
export function plannedOf({ name: file, cases }: CaseFile, dataset: Dataset): readonly PlannedRecording[] {
  let last: Case | undefined;
  return cases(dataset).map((given) => {
    const one = whole(file, given, last);
    const planned = plan(file, one, last?.name);
    last = one;
    return {
      ...planned,
      ...(one.job !== undefined && { job: one.job }),
      ...(one.request !== undefined && { request: one.request }),
      ...(one.counts && { counts: one.counts }),
    };
  });
}

/** Makes recordings one after the other, on one reference panel. */
export class Recorder {
  readonly #panel: Panel;
  readonly #database: PanelDatabase;
  readonly #dataset: Dataset;
  /** The database as the dataset has it, and as it is now. */
  readonly #first: State;
  #now: State;
  #touched = new Set<string>();
  /** Settings of the table `config` that are not as the dataset has them at this moment. */
  #settings: Readonly<Record<string, string | null>> = {};

  private constructor(panel: Panel, database: PanelDatabase, dataset: Dataset, first: State) {
    this.#panel = panel;
    this.#database = database;
    this.#dataset = dataset;
    this.#first = first;
    this.#now = first;
  }

  static async start(panel: Panel, database: PanelDatabase, dataset: Dataset): Promise<Recorder> {
    await checkClock(panel, database);
    return new Recorder(panel, database, dataset, await database.state());
  }

  /** Puts back what the recordings so far changed, and makes sure that nothing else did. */
  async finish(): Promise<void> {
    await this.#startOver();
    const end = await this.#database.state();
    const left = differences(this.#first.rows, end.rows, this.#database.keys);
    if (changedTables(this.#first, end, left).size > 0) {
      throw new Error(`the database is not as it was at the start: ${left[0]?.table ?? 'a next number'}`);
    }
  }

  async #startOver(): Promise<void> {
    await this.#database.restore(this.#touched);
    this.#touched = new Set();
    this.#settings = {};
    this.#now = this.#first;
    await this.#panel.forgetRequests();
  }

  /** Reads the database again and gives what is different since the last time. */
  async #look(): Promise<readonly Change[]> {
    const state = await this.#database.state();
    const changes = differences(this.#now.rows, state.rows, this.#database.keys);
    for (const table of changedTables(this.#now, state, changes)) this.#touched.add(table);
    this.#now = state;
    return changes;
  }

  async file({ name: file, cases }: CaseFile): Promise<readonly Recording[]> {
    const recordings: Recording[] = [];
    const answers = new Map<string, Answer>();
    let last: Case | undefined;
    for (const given of cases(this.#dataset)) {
      const one = whole(file, given, last);
      if (answers.has(one.name)) throw new Error(`${file}/${one.name} is there twice`);
      try {
        recordings.push(await this.#record(plan(file, one, last?.name), one, answers));
      } catch (error) {
        throw new Error(`${file}/${one.name}: ${error instanceof Error ? error.message : String(error)}`, {
          cause: error,
        });
      }
      last = one;
    }
    return recordings;
  }

  async #record(head: Planned, one: Case, answers: Map<string, Answer>): Promise<Recording> {
    const { clock, zone, settings, client, times, shows } = head;
    for (const show of shows) {
      if (!Object.hasOwn(required, show)) throw new Error(`"${show}" is not in required.ts`);
    }
    for (const [name, value] of Object.entries(head.config)) {
      if (this.#panel.isUsual(name, value))
        throw new Error(`${name} has this value anyway, so the case must not set it`);
    }
    if (!one.follows) await this.#startOver();
    const fresh = Object.entries(settings).filter(([item, value]) => this.#settings[item] !== value);
    for (const [item, value] of fresh) await this.#database.setSetting(item, value);
    if (fresh.length > 0) await this.#look();
    this.#settings = { ...this.#settings, ...settings };
    await this.#database.setZone(zones[zone]);
    this.#panel.setConfig({ ...one.config, timeZone: zone });
    this.#panel.setClock(clock);

    if (one.job !== undefined) {
      const exitCode = await this.#panel.runJob(one.job);
      this.#checkStill(clock);
      return { ...head, job: one.job, exitCode, changes: await this.#look() };
    }
    const answerOf = (name: string): Answer => {
      const answer = answers.get(name);
      if (!answer) throw new Error(`there is no answer "${name}" yet`);
      return answer;
    };
    const request = typeof one.request === 'function' ? one.request(answerOf) : one.request;
    if (!request) throw new Error('it has neither a request nor a job');
    if (head.waits !== undefined) {
      if (!one.follows) throw new Error('it waits, and nothing is counted yet');
      await wait(head.waits * 1000);
    }
    const start = performance.now();
    let answer: Answer | undefined;
    for (let i = 0; i < times; i++) {
      const sent = await this.#panel.send(request, client);
      this.#checkStill(clock, sent.date);
      if (answer && !same(answer, sent.answer)) throw new Error(`answer ${i + 1} is not like the ones before it`);
      answer = sent.answer;
    }
    if (performance.now() - start > longest) throw new Error('it took too long for the rate limits of one minute');
    if (!answer) throw new Error('it was not sent');
    answers.set(one.name, answer);
    const error = answer.status === 500 ? ['error-500'] : [];
    const counts = one.counts && { counts: await this.#panel.counts() };
    return { ...head, shows: [...shows, ...error], request, answer, ...counts, changes: await this.#look() };
  }

  #checkStill(clock: number, date = clock): void {
    if (this.#panel.clock !== String(clock) || date !== clock) throw new Error('the clock moved during the recording');
  }
}

const inherited = ({ clock, zone, config, settings, client }: Case): Partial<Case> => ({
  ...(clock !== undefined && { clock }),
  ...(zone !== undefined && { zone }),
  ...(config !== undefined && { config }),
  ...(settings !== undefined && { settings }),
  ...(client !== undefined && { client }),
});
