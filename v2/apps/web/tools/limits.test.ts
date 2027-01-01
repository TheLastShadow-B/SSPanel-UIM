import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { expect, test } from 'vitest';
import { Late, within } from './limits.ts';

const never = new Promise<never>(() => null);

test('ends with the work, or when the time is over, also when the work never ends', async () => {
  await expect(within(10_000, Promise.resolve('done'))).resolves.toBe('done');
  await expect(within(10_000, Promise.reject(new Error('its own fault')))).rejects.toThrow('its own fault');
  await expect(within(20, never)).rejects.toThrow(new Late(20));
});

test('a program that hangs ends when it is told to, and says what it was at', async () => {
  // like the real ones: another has asked for the signal as well, and a server keeps the program going
  const program = `
    import { createServer } from 'node:http';
    import { named, sayWhereWhenStopped } from ${JSON.stringify(resolve(import.meta.dirname, 'limits.ts'))};
    sayWhereWhenStopped();
    process.on('SIGTERM', () => null);
    createServer().listen(0, '127.0.0.1');
    await named('a page that is done', async () => null);
    void named('a page that hangs', () => new Promise(() => null));
    console.log('ready');
  `;
  const child = spawn(process.execPath, ['--input-type=module', '-e', program]);
  let said = '';
  child.stdout.setEncoding('utf8').on('data', (text: string) => {
    said += text;
    if (text.includes('ready')) child.kill('SIGTERM');
  });
  await once(child, 'close');
  expect(said).toBe('ready\nstopped; 1 done, under way: a page that hangs (for 0 s)\n');
  expect(child.exitCode).toBe(143);
});
