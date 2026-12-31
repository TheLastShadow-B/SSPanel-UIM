import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { v2 } from './paths.ts';

export interface Finished {
  readonly code: number;
  readonly stdout: string;
  /** Standard output and standard error, in the order they came. */
  readonly output: string;
}

export function exec(
  command: string,
  args: readonly string[],
  options: { readonly cwd?: string; readonly env?: NodeJS.ProcessEnv } = {},
): Promise<Finished> {
  return new Promise((done, fail) => {
    const child = spawn(command, args, {
      cwd: options.cwd ?? v2,
      env: { ...process.env, ...options.env },
      stdio: ['ignore', 'pipe', 'pipe'],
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
    child.on('error', fail);
    child.on('close', (code, signal) => {
      if (code === null) fail(new Error(`${command} was stopped by ${signal ?? 'a signal'}`));
      else done({ code, stdout, output });
    });
  });
}

/** Runs a program that the workspace installed. */
export const tool = (name: string, args: readonly string[]): Promise<Finished> =>
  exec(resolve(v2, 'node_modules/.bin', name), args);
