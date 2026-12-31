import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { Agent, request as httpRequest } from 'node:http';
import { join } from 'node:path';
import { Redis } from 'ioredis';
import type { Json } from './case.ts';
import leftOut from './headers-left-out.json' with { type: 'json' };
import type { Answer, Header, Request } from './recording.ts';

const isLeftOut = new Set(leftOut.headers.map(({ name }) => name.toLowerCase()));

/** The answer, and what the web server's clock said when it was sent. */
export interface Sent {
  readonly answer: Answer;
  readonly date: number;
}

/** Everything of the reference panel except its database. The recorder runs on the panel's own network address. */
export class Panel {
  readonly #agent = new Agent({ keepAlive: true, maxSockets: 1 });
  readonly #redis = new Redis({ host: '127.0.0.1', port: 6379, maxRetriesPerRequest: 0 });
  /** A folder that the panel's containers read: the clock, the changed settings, and the way to the jobs. */
  readonly #folder: string;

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

  /** Forgets how many requests were counted: Redis keeps the real time, whatever the panel's clock says. */
  async forgetRequests(): Promise<void> {
    await this.#redis.flushall();
  }

  send({ method, target, headers, body }: Request, client: string): Promise<Sent> {
    const sized = body.length > 0 || method === 'POST';
    const lines = [
      ...headers,
      { name: 'X-Reference-Client', value: client },
      ...(sized ? [{ name: 'Content-Length', value: String(body.length) }] : []),
    ];
    return new Promise((resolve, reject) => {
      const sending = httpRequest(
        {
          host: '127.0.0.1',
          port: 80,
          method,
          path: target,
          headers: lines.flatMap(({ name, value }) => [name, value]),
          setHost: false,
          agent: this.#agent,
          timeout: 30_000,
        },
        (incoming) => {
          const parts: Buffer[] = [];
          incoming.on('data', (part: Buffer) => parts.push(part));
          incoming.on('error', reject);
          incoming.on('end', () => {
            const raw = incoming.rawHeaders;
            const all: Header[] = raw.flatMap((name, index) =>
              index % 2 === 0 ? [{ name, value: raw[index + 1] ?? '' }] : [],
            );
            const kept = all.filter(({ name }) => !isLeftOut.has(name.toLowerCase()));
            kept.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
            const date = Date.parse(all.find(({ name }) => name === 'Date')?.value ?? '') / 1000;
            resolve({ answer: { status: incoming.statusCode ?? 0, headers: kept, body: Buffer.concat(parts) }, date });
          });
        },
      );
      sending.on('timeout', () => sending.destroy(new Error(`no answer to ${method} ${target}`)));
      sending.on('error', reject);
      sending.end(body);
    });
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
    this.#agent.destroy();
    this.#redis.disconnect();
  }
}
