import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { text } from 'node:stream/consumers';
import { systemClock } from '@panel/core';
import { afterEach } from 'vitest';
import { fetchFrom } from '../../testing/harness.ts';

/** For how long something takes. */
export const now = (): number => systemClock.now().getTime();

/** What every start needs and no case is about. */
export const usual = {
  PANEL_ENV: 'test',
  PANEL_KEY: 'the-key-of-the-installation',
  PANEL_BASE_URL: 'http://127.0.0.1',
  PANEL_NODE_KEY: 'the-key-of-the-nodes',
  PANEL_HTTP_PORT: '0',
};

const running = new Set<ChildProcess>();
afterEach(() => {
  for (const child of running) child.kill('SIGKILL');
  running.clear();
});

export interface Answer {
  readonly status: number | undefined;
  readonly headers: Readonly<Record<string, string | string[] | undefined>>;
  readonly body: string;
  readonly ms: number;
}

/** Starts the panel as its own program, with these values and nothing else of this environment. */
export function start(environment: Readonly<Record<string, string>>) {
  const child = spawn(process.execPath, [resolve(import.meta.dirname, '../../main.ts')], {
    env: { PATH: process.env['PATH'], ...usual, ...environment },
  });
  running.add(child);
  let output = '';
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8').on('data', (part: string) => {
      output += part;
    });
  }
  const over = once(child, 'close').then(([code]: unknown[]) => code);
  const port = async (): Promise<number> => {
    for (;;) {
      const found = /"port":(\d+),"msg":"listening"/.exec(output)?.[1];
      if (found !== undefined) return Number(found);
      if (child.exitCode !== null) throw new Error(`it ended before it listened: ${output}`);
      await new Promise((go) => setTimeout(go, 10));
    }
  };
  return {
    /** Waits until it ends by itself, and returns its code; null when it goes on. */
    ended: async (): Promise<unknown> => {
      const timer = setTimeout(() => child.kill('SIGKILL'), 10_000);
      const code = await over;
      clearTimeout(timer);
      return code;
    },
    output: () => output,
    listening: port,
    /** Asks it something, as the name that it is configured with. */
    ask: async (path: string): Promise<Answer> => {
      const at = await port();
      const from = now();
      const response = await fetchFrom(at, path, { host: '127.0.0.1', headers: { host: '127.0.0.1' } });
      const body = await text(response);
      return { status: response.statusCode, headers: response.headers, body, ms: now() - from };
    },
  };
}

/** How long something took, and how it ended. */
export async function timed(work: Promise<unknown>): Promise<{ readonly ms: number; readonly error: unknown }> {
  const from = now();
  const error = await work.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  return { ms: now() - from, error };
}
