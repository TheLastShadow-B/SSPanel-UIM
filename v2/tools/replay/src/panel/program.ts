import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';

/** How long a program may take to start, or a job to end. */
const patienceMs = 60_000;

/** A program did not start, or stopped. The message ends with what it said last. */
export class ProgramError extends Error {
  override readonly name = 'ProgramError';
}

const property = (value: unknown, key: string): unknown =>
  typeof value === 'object' && value !== null && Object.hasOwn(value, key) ? Reflect.get(value, key) : undefined;

const parse = (line: string): unknown => {
  try {
    return JSON.parse(line);
  } catch {
    return undefined;
  }
};

/** An error in the program's log, in one line: what it was, and the first place in our own code. */
function describeError(entry: unknown): string {
  const error = property(entry, 'error');
  const stack = property(error, 'stack');
  const places: readonly unknown[] = Array.isArray(stack) ? stack : [];
  const own = places.find((place) => typeof place === 'string' && !/node_modules|node:/.test(place));
  const texts = [property(error, 'type'), property(error, 'message') ?? property(entry, 'msg'), own ?? places[0]];
  return texts.filter((text) => typeof text === 'string' && text !== '').join(' ');
}

const run = (file: string, args: readonly string[], environment: Readonly<Record<string, string>>): ChildProcess =>
  // nothing else of this environment reaches it, so that a run in a slot is the same as one anywhere else
  spawn(process.execPath, [file, ...args], {
    env: { PATH: process.env['PATH'], ...environment },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

/** The new panel's server as a program of its own, listening on a port of this machine. */
export class Server {
  readonly #child: ChildProcess;
  /** It has ended, and everything that it said has been heard. */
  readonly #closed: Promise<unknown>;
  readonly #said: string[] = [];
  #errors: string[] = [];
  #port: number | undefined;

  private constructor(child: ChildProcess) {
    this.#child = child;
    this.#closed = new Promise((resolve) => child.once('close', resolve));
    for (const stream of [child.stdout, child.stderr]) {
      if (stream)
        createInterface({ input: stream }).on('line', (line) => {
          this.#hear(line);
        });
    }
  }

  #hear(line: string): void {
    if (!/^\s*(at .*)?$/.test(line)) this.#said.push(line);
    if (this.#said.length > 5) this.#said.shift();
    const entry = parse(line);
    const [level, message, port] = ['level', 'msg', 'port'].map((key) => property(entry, key));
    if (message === 'listening' && typeof port === 'number') this.#port = port;
    if (typeof level === 'number' && level >= 50) this.#errors.push(describeError(entry));
  }

  static async start(
    file: string,
    args: readonly string[],
    environment: Readonly<Record<string, string>>,
  ): Promise<Server> {
    const server = new Server(run(file, args, environment));
    const end = performance.now() + patienceMs;
    while (server.#port === undefined) {
      if (!server.runs || performance.now() > end) {
        await server.stop();
        // it can have ended before its last words are here
        await server.#closed;
        throw new ProgramError(`the server did not start; it said: ${server.#said.join(' ') || 'nothing'}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    return server;
  }

  get port(): number {
    return this.#port ?? 0;
  }

  get runs(): boolean {
    return this.#child.exitCode === null && this.#child.signalCode === null;
  }

  /** What it wrote into its log as errors since the last time, one line for each. */
  takeErrors(): readonly string[] {
    const errors = this.#errors;
    this.#errors = [];
    return errors;
  }

  async stop(): Promise<void> {
    if (!this.runs) return;
    const ended = once(this.#child, 'exit');
    this.#child.kill('SIGKILL');
    await ended;
  }
}

/** Runs a program to its end and gives its exit code. */
export async function runToEnd(
  file: string,
  args: readonly string[],
  environment: Readonly<Record<string, string>>,
): Promise<{ readonly exitCode: number; readonly said: string }> {
  const child = run(file, args, environment);
  const lines: string[] = [];
  for (const stream of [child.stdout, child.stderr]) {
    if (stream) createInterface({ input: stream }).on('line', (line) => lines.push(line));
  }
  const late = setTimeout(() => child.kill('SIGKILL'), patienceMs);
  await once(child, 'close');
  clearTimeout(late);
  if (child.exitCode === null) throw new ProgramError(`the job did not end: ${lines.slice(-3).join(' ')}`);
  return { exitCode: child.exitCode, said: lines.slice(-3).join(' ') };
}
