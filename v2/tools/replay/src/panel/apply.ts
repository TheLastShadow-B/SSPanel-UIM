import type { inSession } from '@panel/db/tools';
import type { Change } from '@panel/recorder';

export type Session = Parameters<Parameters<typeof inSession>[1]>[0];

export const quote = (name: string): string => `\`${name.replaceAll('`', '``')}\``;

/** The change that takes this one back. */
export const undo = ({ table, key, before, after }: Change): Change => ({
  table,
  key,
  ...(after && { before: after }),
  ...(before && { after: before }),
});

/** Makes a change. What it says about the row before has to be true, so a database in another state is noticed. */
export async function apply(session: Session, { table, key, before, after }: Change): Promise<void> {
  const [columns, values] = [Object.keys(after ?? {}), Object.values(after ?? {})];
  const where = { ...key, ...before };
  const test = Object.keys(where)
    .map((column) => `${quote(column)} <=> ?`)
    .join(' AND ');
  const { affected } =
    before === undefined
      ? await session.run(
          `INSERT INTO ${quote(table)} (${columns.map(quote).join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
          values,
        )
      : after === undefined
        ? await session.run(`DELETE FROM ${quote(table)} WHERE ${test}`, Object.values(where))
        : await session.run(
            `UPDATE ${quote(table)} SET ${columns.map((column) => `${quote(column)} = ?`).join(', ')} WHERE ${test}`,
            [...values, ...Object.values(where)],
          );
  if (affected !== 1) {
    throw new Error(`the row ${table} ${JSON.stringify(key)} is not as it should be before this change`);
  }
}
