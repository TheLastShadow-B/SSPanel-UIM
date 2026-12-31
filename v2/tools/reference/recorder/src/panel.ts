import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { join } from 'node:path';
import { Redis } from 'ioredis';
import type { Json } from './case.ts';
import leftOut from './headers-left-out.json' with { type: 'json' };
import type { Answer, Count, Request } from './recording.ts';
import { Wire } from './wire.ts';

const isLeftOut = new Set(leftOut.headers.map(({ name }) => name.toLowerCase()));

/** How the counters of /mod_mu begin in Redis. Behind it come what is counted and the seconds that a counter lives. */
const counters = { address: 'sspanel_webapi_ip:', key: 'sspanel_webapi_key:' } as const;

/** The answer, and what the web server's clock said when it was sent. */
export interface Sent {
  readonly answer: Answer;
  readonly date: number;
}

/** Everything of the reference panel except its database. The recorder runs on the panel's own network address. */
export class Panel {
  readonly #wire = new Wire(80);
  readonly #redis = new Redis({ host: '127.0.0.1', port: 6379, maxRetriesPerRequest: 0 });
  /** A folder that the panel's containers read: the clock, the changed settings, and the way to the jobs. */
  readonly #folder: string;
  #usual: ReadonlyMap<string, unknown> | undefined;

  constructor(folder: string) {
    this.#folder = folder;
  }

  /** In one step, so that nobody reads half a file. */
  #write(name: string, text: string): void {
    const fresh = join(this.#folder, 'recorder-new');
    writeFileSync(fresh, text, { mode: 0o644 });
    renameSync(fresh, join(this.#folder, name));
  }

  /** Stops every clock of the panel at this second. */
  setClock(seconds: number): void {
    this.#write('now', `${seconds}\n`);
  }

  get clock(): string {
    return readFileSync(join(this.#folder, 'now'), 'utf8').trim();
  }

  /** Settings on top of those in config.php, for every request and job from now on. */
  setConfig(config: Readonly<Record<string, Json>>): void {
    this.#write('config.json', JSON.stringify(config));
  }

  /** Whether config.php has this value for a setting anyway; record.sh asked it before the first recording. */
  isUsual(name: string, json: string): boolean {
    if (!this.#usual) {
      const usual: unknown = JSON.parse(readFileSync(join(this.#folder, 'usual.json'), 'utf8'));
      this.#usual = new Map(Object.entries(usual ?? {}));
    }
    return JSON.stringify(this.#usual.get(name)) === json;
  }

  /** Forgets how many requests were counted: Redis keeps the real time, whatever the panel's clock says. */
  async forgetRequests(): Promise<void> {
    await this.#redis.flushall();
  }

  /** What the limits of /mod_mu have counted since then, addresses first. */
  async counts(): Promise<readonly Count[]> {
    const counts: Count[] = [];
    for (const what of ['address', 'key'] as const) {
      for (const name of (await this.#redis.keys(`${counters[what]}*`)).sort()) {
        const [, value] = /^(.*):60$/s.exec(name.slice(counters[what].length)) ?? [];
        if (value === undefined) throw new Error(`a counter that does not live for a minute: ${name}`);
        counts.push({ of: what, value, count: Number(await this.#redis.get(name)) });
      }
    }
    return counts;
  }

  /** Sends what the recording says, and two headers more: the length of a body, and who asks. */
  async send(request: Request, client: string): Promise<Sent> {
    const { method, headers, body } = request;
    const answer = await this.#wire.send({
      ...request,
      headers: [
        ...headers,
        { name: 'X-Reference-Client', value: client },
        ...(body.length > 0 || method === 'POST' ? [{ name: 'Content-Length', value: String(body.length) }] : []),
      ],
    });
    const date = Date.parse(answer.headers.find(({ name }) => name === 'Date')?.value ?? '') / 1000;
    const kept = answer.headers.filter(({ name }) => !isLeftOut.has(name.toLowerCase()));
    kept.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    return { answer: { ...answer, headers: kept }, date };
  }

  /**
   * Runs a job of the old panel's command line and gives its exit code. This program is in a container and cannot
   * start one in another: record.sh waits outside for the words, runs `php xcat` with them and writes the code.
   */
  async runJob(words: string): Promise<number> {
    if (!/^\w+( \w+)*$/.test(words)) throw new Error(`not the words of a job: ${words}`);
    writeFileSync(join(this.#folder, 'job'), `${words}\n`);
    const file = await open(join(this.#folder, 'job-done'));
    try {
      const code = (await file.readFile('utf8')).trim();
      if (!/^\d+$/.test(code)) throw new Error(`the job "${words}" did not run`);
      return Number(code);
    } finally {
      await file.close();
    }
  }

  close(): void {
    this.#wire.close();
    this.#redis.disconnect();
  }
}
