// The panel command, inside a container. v2/bin/panel starts this file.
// It runs before anything is installed: until `install` has finished, only Node's own modules may be loaded.
import { mkdirSync } from 'node:fs';
import { out } from './lib/paths.ts';

interface Command {
  readonly summary: string;
  readonly run: (args: readonly string[]) => Promise<number>;
}

// One line per command.
const commands: Readonly<Record<string, Command>> = {
  check: {
    summary:
      'run every check; `check <name>` runs one, `check --web` and `check --no-web` a half each, `check --list` lists them',
    run: async (args) => (await import('./commands/check.ts')).check(args),
  },
  status: { summary: 'the scoreboard', run: async () => (await import('./commands/status.ts')).status() },
  db: {
    summary: 'the database: `db` alone lists what it can do',
    run: async (args) => (await import('./commands/db.ts')).db(args),
  },
  up: {
    summary: 'used by the runner: makes what a local copy needs before it starts',
    run: async (args) => (await import('./commands/up.ts')).up(args),
  },
};

const [name = '', ...args] = process.argv.slice(2);
const command = Object.hasOwn(commands, name) ? commands[name] : undefined;
if (command) {
  // the runner always brings this folder back, so it always exists
  mkdirSync(out, { recursive: true });
  process.exitCode = await command.run(args);
} else {
  console.error(`panel: ${name ? `unknown command "${name}"` : 'which command?'}`);
  for (const [known, { summary }] of Object.entries(commands)) console.error(`  ${known.padEnd(8)} ${summary}`);
  process.exitCode = 2;
}
