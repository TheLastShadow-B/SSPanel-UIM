import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { exec } from '../../lib/exec.ts';
import { array, number, object, parseJson, string } from '../../lib/json.ts';
import { brokenConfigs } from './own-rows.ts';
import type { Tables } from './rows.ts';

/** Accounts of the made-up data. The notes in tools/dataset/src/customers.ts say what each one is. */
export const people = { operator: '17', customer: '3', banned: '6' } as const;
/** Callers that have no account and only what is written here. */
export const agents = {
  nodes: { nodes: 'read' },
  probes: { probes: 'read' },
  neither: { customers: 'edit' },
} as const;
export type Caller = keyof typeof people | keyof typeof agents | 'nobody';

export interface Ask {
  readonly as: Caller;
  readonly path: string;
  /** HEAD: only what would stand above the answer. */
  readonly method?: 'HEAD';
  /** Seconds since 1970. */
  readonly at: number;
  /** The database does not answer. */
  readonly away?: boolean;
}

export interface Answer {
  readonly status: number;
  /** All headers, as text. */
  readonly head: string;
  /** As it was sent. */
  readonly body: string;
  /** How many statements went to the database, those for who is asking among them. */
  readonly statements: number;
}

export interface Answers {
  readonly answers: readonly Answer[];
  readonly logged: string;
}

/** Fills a database with these rows and asks a panel in this zone all of this, in a program of its own. */
export async function askPanel(tables: Tables, asks: readonly Ask[], zone: string): Promise<Answers> {
  const folder = mkdtempSync(join(tmpdir(), 'panel-nodes-'));
  try {
    const file = join(folder, 'questions.json');
    const nodes = new Set(tables.of('node').map((row) => Number(row['id'])));
    const settings = brokenConfigs.filter(([node]) => nodes.has(node)).map(([node, , text]) => ({ node, text }));
    writeFileSync(file, JSON.stringify({ dataset: tables.dataset(), zone, settings, people, agents, asks }));
    const { code, stdout, output } = await exec(process.execPath, ['apps/api/dev/ask-nodes.ts', file]);
    if (code !== 0) throw new Error(`the panel could not be asked: ${output.slice(-2000)}`);
    const all = object(parseJson(stdout), 'what the program printed');
    const answers = array(all['answers'], 'the answers').map((item): Answer => {
      const { status, head, body, statements } = object(item, 'an answer');
      return {
        status: number(status, 'status'),
        head: string(head, 'head'),
        body: string(body, 'body'),
        statements: number(statements, 'statements'),
      };
    });
    if (answers.length !== asks.length) throw new Error(`${asks.length} questions, ${answers.length} answers`);
    return { answers, logged: string(all['logged'], 'logged') };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
