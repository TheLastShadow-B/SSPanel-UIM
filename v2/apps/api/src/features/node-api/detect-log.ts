import { phpTime, toPhpInt } from '@panel/legacy';
import { batches, field, reportThatCounts } from './reports.ts';

const rowsAtOnce = 1000;

/** POST /mod_mu/users/detectlog: which customers did what a rule forbids. Each entry can be one step to a ban. */
export const detectLog = reportThatCounts('detectlog', async (trx, { entries, nodeId, arrived }) => {
  for (const piece of batches(entries, rowsAtOnce)) {
    await trx
      .insertInto('detect_log')
      .values(
        piece.map((entry) => ({
          user_id: toPhpInt(field(entry, 'user_id')),
          list_id: toPhpInt(field(entry, 'list_id')),
          node_id: nodeId,
          datetime: phpTime(arrived),
        })),
      )
      .execute();
  }
  return undefined;
});
