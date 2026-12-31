import { transaction } from '@panel/db';
import { phpTime, toPhpInt } from '@panel/legacy';
import { field, inPieces, reportOf } from './reports.ts';

const rowsAtOnce = 1000;

/** POST /mod_mu/users/detectlog: which customers did what a rule forbids. */
export const detectLog = reportOf(async ({ entries, nodeId, call: { db, services } }) => {
  const now = phpTime(services.clock.now());
  // all of them or none: one that is written twice counts twice against the customer
  await transaction(db, async (trx) => {
    for (const piece of inPieces(entries, rowsAtOnce)) {
      await trx
        .insertInto('detect_log')
        .values(
          piece.map((entry) => ({
            user_id: toPhpInt(field(entry, 'user_id')),
            list_id: toPhpInt(field(entry, 'list_id')),
            node_id: nodeId,
            datetime: now,
          })),
        )
        .execute();
    }
  });
});
