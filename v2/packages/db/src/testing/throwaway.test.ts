import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { expect, test } from 'vitest';
import { inSession } from '../connection/session.ts';
import { createThrowaway, testServer } from './throwaway.ts';

// a family of its own, so that the other tests, which run at the same time, do not clean up here
const server = { ...testServer(), prefix: `${testServer().prefix}sweep_` };
const nothing = { baseline: false, migrations: [] };

test('what a killed run leaves is removed by the next, and a run that is still going keeps its database', async () => {
  const going = await createThrowaway(server, nothing);
  const databases = () =>
    inSession(
      going.options,
      async (session) => {
        const all = (await session.rows('SHOW DATABASES')).map((row) => String(Object.values(row)[0]));
        return all.filter((name) => name.startsWith(server.prefix)).sort();
      },
      { inside: false },
    );
  const program = `
    const { createThrowaway } = await import(${JSON.stringify(resolve(import.meta.dirname, 'throwaway.ts'))});
    const { options } = await createThrowaway(JSON.parse(process.env.SERVER), { baseline: false, migrations: [] });
    console.log(options.name);`;
  const child = spawn(process.execPath, ['--input-type=module', '--eval', program], {
    env: { ...process.env, SERVER: JSON.stringify(server) },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const ended = once(child, 'exit');
  const said: unknown[] = await once(child.stdout.setEncoding('utf8'), 'data');
  const left = String(said[0]).trim();
  expect(await databases()).toEqual([going.options.name, left].sort());

  child.kill('SIGKILL');
  await ended;
  // the server notices within a moment that the connection is gone
  await expect
    .poll(async () => {
      const next = await createThrowaway(server, nothing);
      await next.drop();
      return databases();
    })
    .toEqual([going.options.name]);
  await going.drop();
});
