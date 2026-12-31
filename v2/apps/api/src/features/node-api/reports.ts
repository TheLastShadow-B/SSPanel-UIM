import { sql, type RawBuilder } from '@panel/db';
import { fromPhpJson, phpArray, PhpMap, type PhpValue } from '@panel/legacy';
import { done, refused } from './answer.ts';
import type { NodeCall, NodeRoute } from './mount.ts';
import { forNode, type NodeRow } from './node.ts';

/** What a report is about, for whoever books it. */
export interface Report {
  readonly node: NodeRow;
  /**
   * The id of the node for a row that names it, as the text that was sent. The database finds node 1 for `1abc` as
   * well, but does not write such a text into a number, and the report fails.
   */
  readonly nodeId: RawBuilder<number>;
  readonly entries: readonly PhpValue[];
  readonly call: NodeCall;
}

const isList = (value: PhpValue | undefined): value is readonly PhpValue[] => Array.isArray(value);

/** What an entry says under this name. One that is no object, or that does not have it, says null. */
export const field = (entry: PhpValue, name: string): PhpValue =>
  (entry instanceof PhpMap ? entry.get(name) : undefined) ?? null;

/**
 * A report of a node: a list under `data`. The list is looked at before the node is. `book` writes down what it says.
 * When it throws, the node gets an error and sends the same again, so nothing that has been written may count twice.
 */
export const reportOf =
  (book: (report: Report) => Promise<void>): NodeRoute['handle'] =>
  async (call) => {
    const report = fromPhpJson(await call.body(), { objects: true });
    const entries = report instanceof PhpMap ? report.get('data') : undefined;
    if (!isList(entries)) return refused('Invalid data.');
    const id = call.query.get('node_id');
    return forNode(call.db, id, async (node) => {
      await book({ node, nodeId: sql<number>`${id === phpArray ? null : id}`, entries, call });
      return done('ok');
    });
  };

/** Statements of a size that the database takes, whatever the size of a report. */
export function* inPieces<T>(list: readonly T[], size: number): Generator<readonly T[]> {
  for (let from = 0; from < list.length; from += size) yield list.slice(from, from + size);
}
