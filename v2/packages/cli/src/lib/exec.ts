import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { v2 } from './paths.ts';

export interface Finished {
  readonly code: number;
  readonly stdout: string;
  /** Standard output and standard error, in the order they came. */
  readonly output: string;
}

/**
 * In seconds: a program that opens many pages and is not done by then hangs. It is told to stop and says what it was at.
 * It does not say how fast a machine has to be, so it is twice what the slowest one needs.
 */
export const pagesHangAfter = 480;

/** No other program of a check needs half of it. One that hangs is stopped without a word, so this is the longer one. */
const limitMs = (pagesHangAfter + 60) * 1000;

/**
 * Runs a program to its end. One that takes too long is stopped, with everything it has started, and the error holds
 * the end of what it had said until then.
 */
export function exec(
  command: string,
  args: readonly string[],
  options: { readonly cwd?: string; readonly env?: NodeJS.ProcessEnv; readonly limitMs?: number } = {},
): Promise<Finished> {
  const most = options.limitMs ?? limitMs;
  return new Promise((done, fail) => {
    const child = spawn(command, args, {
      cwd: options.cwd ?? v2,
      env: { ...process.env, ...options.env },
      stdio: ['ignore', 'pipe', 'pipe'],
      // a group of its own, so that it can be stopped together with what it has started
      detached: true,
    });
    let stdout = '';
    let output = '';
    child.stdout.setEncoding('utf8').on('data', (text: string) => {
      stdout += text;
      output += text;
    });
    child.stderr.setEncoding('utf8').on('data', (text: string) => {
      output += text;
    });
    const timer = setTimeout(() => {
      const words = `${command} was not done after ${most / 1000} s and was stopped; it had said: ${output.slice(-3000)}`;
      fail(new Error(words));
      try {
        if (child.pid !== undefined) process.kill(-child.pid, 'SIGKILL');
      } catch {
        // nothing of it is left
      }
    }, most);
    child.on('error', (error) => {
      clearTimeout(timer);
      fail(error);
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      if (code === null) fail(new Error(`${command} was stopped by ${signal ?? 'a signal'}`));
      else done({ code, stdout, output });
    });
  });
}

/** Runs a program that the workspace installed. */
export const tool = (name: string, args: readonly string[]): Promise<Finished> =>
  exec(resolve(v2, 'node_modules/.bin', name), args);
