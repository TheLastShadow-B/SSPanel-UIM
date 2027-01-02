import type { Unit } from '@panel/db';

const month = 30 * 86_400;

/**
 * Removes what nobody needs any more: results and sent messages after 30 days, and mutes that ended so long ago. Faults
 * stay, and so does a message as long as something that it told is still open, because its end answers it.
 */
export async function tidy(db: Unit, now: number): Promise<void> {
  const before = now - month;
  await db.deleteFrom('health_result').where('tested_at', '<', before).execute();
  await db
    .deleteFrom('health_message')
    .where('sent_at', '<', before)
    .where((message) =>
      message.not(
        message.exists(
          message
            .selectFrom('health_fault')
            .select('health_fault.id')
            .whereRef('health_fault.message_id', '=', 'health_message.id')
            .where('open_name', 'is not', null),
        ),
      ),
    )
    .execute();
  await db.deleteFrom('health_mute').where('ends_at', '<', before).execute();
}
