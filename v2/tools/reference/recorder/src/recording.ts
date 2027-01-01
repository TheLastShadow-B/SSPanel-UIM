import type { Zone } from '@panel/dataset';

export interface Header {
  readonly name: string;
  readonly value: string;
}

export interface Request {
  readonly method: string;
  /** The path with everything after it, as it stands in the first line of the request. */
  readonly target: string;
  readonly headers: readonly Header[];
  readonly body: Buffer;
}

export interface Answer {
  readonly status: number;
  /** Without those in headers-left-out.json, sorted by name. */
  readonly headers: readonly Header[];
  readonly body: Buffer;
}

/** One row that is different afterwards. A row that is new has no `before`, one that is gone no `after`. */
export interface Change {
  readonly table: string;
  /** The columns of the primary key. */
  readonly key: Readonly<Record<string, string>>;
  /** Of a row that changed, only the columns that did. */
  readonly before?: Readonly<Record<string, string | null>>;
  readonly after?: Readonly<Record<string, string | null>>;
}

/** How many requests are counted in this minute for an address, or for what stood in the place of the key. */
export interface Count {
  readonly of: 'address' | 'key';
  readonly value: string;
  readonly count: number;
}

/** What was asked of the old panel: a request over HTTP, or a job on the command line. */
export type Doing =
  { readonly request: Request; readonly answer: Answer } | { readonly job: string; readonly exitCode: number };

export type Recording = Doing & {
  /** `<file>/<name>`; no other recording of the group has it. */
  readonly name: string;
  /** What it is there for, in a few words. */
  readonly about: string;
  /** The required cases that it shows; see required.ts. */
  readonly shows: readonly string[];
  /** The moment on every clock of the panel, in seconds. It stands still. */
  readonly clock: number;
  readonly zone: Zone;
  /** Settings of the file config/.config.php that are not as the reference panel has them, as JSON. */
  readonly config: Readonly<Record<string, string>>;
  /** Settings of the table `config` that are not as the dataset has them. null: the table has no such row. */
  readonly settings: Readonly<Record<string, string | null>>;
  /** The recording that was made just before, whose database and rate limits this one starts from. Otherwise: the dataset. */
  readonly after?: string;
  /** Seconds of real time that pass before the request. Everything else is done at once. */
  readonly waits?: number;
  /** The address that the request comes from. */
  readonly client: string;
  /** How often the same request was sent. Every answer was this one. */
  readonly times: number;
  /** What the limits of /mod_mu have counted afterwards. Only there where the answer alone does not say it. */
  readonly counts?: readonly Count[];
  readonly changes: readonly Change[];
};

/** Where recordings come from. Every file begins with this. */
export interface Origin {
  readonly group: string;
  /** The commit of the old panel. */
  readonly commit: string;
  readonly seed: number;
  readonly size: string;
  /** SHA-256 of the dataset. */
  readonly dataset: string;
  readonly versions: Readonly<Record<string, string>>;
}

export interface RecordingFile {
  readonly origin: Origin;
  readonly recordings: readonly Recording[];
}
