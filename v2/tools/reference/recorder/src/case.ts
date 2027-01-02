import { tokenOf, type Format, type Size, type Zone } from '@panel/dataset';
import type { Dataset } from '@panel/db/tools';
import type { Answer, Header, Request } from './recording.ts';

export type Json = string | number | boolean | null | readonly Json[] | { readonly [key: string]: Json };

/** The answers that this file has got so far, by the name of the case without the name of the file. */
export type AnswerOf = (name: string) => Answer;

/** One recording to make. */
export interface Case {
  /** Part of the recording's name. Once recorded, it stays. */
  readonly name: string;
  readonly about: string;
  /** Names from required.ts. */
  readonly shows?: readonly string[];
  /** Seconds. Without it, the moment of the dataset. */
  readonly clock?: number;
  /** Without it, Asia/Shanghai. */
  readonly zone?: Zone;
  /** Settings of config/.config.php. */
  readonly config?: Readonly<Record<string, Json>>;
  /** Settings of the table `config`. null takes the row away. */
  readonly settings?: Readonly<Record<string, string | null>>;
  /** Starts from what the case before it left. Without it, from the dataset and with fresh rate limits. */
  readonly follows?: true;
  /** Seconds of real time to let pass before the request, for the end of a minute that is counted. Needs `follows`. */
  readonly waits?: number;
  /** Record what the limits of /mod_mu have counted afterwards. */
  readonly counts?: true;
  /** The address of whoever asks. Without it, 127.0.0.1. */
  readonly client?: string;
  /** Send the request so often. Every answer has to be the same. */
  readonly times?: number;
  /** A request, or how to make one from an earlier answer. */
  readonly request?: Request | ((answerOf: AnswerOf) => Request);
  /** Instead of a request: what to run with `php xcat`. */
  readonly job?: string;
}

/** A file of recordings. */
export interface CaseFile {
  readonly name: string;
  readonly cases: (dataset: Dataset) => readonly Case[];
}

export interface Group {
  readonly name: string;
  /** Which dataset its recordings start from. */
  readonly size: Size;
  readonly files: readonly CaseFile[];
}

/** Where the reference panel thinks it is. */
export const host = 'panel.example.com';
/** The key of the reference panel, as its settings have it. */
export const key = 'reference-node-key';

const headersOf = (headers: Readonly<Record<string, string>>): Header[] =>
  Object.entries({ Host: host, ...headers }).map(([name, value]) => ({ name, value }));

export const request = (
  method: string,
  target: string,
  { headers = {}, body = '' }: { headers?: Readonly<Record<string, string>>; body?: string | Buffer } = {},
): Request => ({ method, target, headers: headersOf(headers), body: Buffer.from(body) });

/** A request of a node: the right key, then what else the address says. */
export const ask = (path: string, query = '', headers: Readonly<Record<string, string>> = {}): Request =>
  request('GET', `/mod_mu${path}?key=${key}${query && `&${query}`}`, { headers });

/** A request of a customer's app: the customer by number, or what stands where the token belongs. */
export const subscribe = (
  customer: number | string,
  format: Format | (string & {}),
  headers: Readonly<Record<string, string>> = {},
): Request =>
  request('GET', `/sub/${typeof customer === 'number' ? tokenOf(customer) : customer}/${format}`, { headers });

/** A report of a node. A body that is not a text is sent as JSON. */
export const report = (path: string, query: string, body: Json | Buffer): Request =>
  request('POST', `/mod_mu${path}?key=${key}${query && `&${query}`}`, {
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body),
  });

export function rowsOf(dataset: Dataset, table: string): readonly Readonly<Record<string, string | null>>[] {
  const found = dataset.tables.find((one) => one.table === table);
  return (found?.rows ?? []).map((row) =>
    Object.fromEntries((found?.columns ?? []).map((column, index) => [column, row[index] ?? null])),
  );
}
