import { createHash } from 'node:crypto';
import type { Unit } from '@panel/db';
import { toPhpJson, type PhpValue } from '@panel/legacy';
import { z } from 'zod';
import { json } from './answer.ts';
import type { NodeCall } from './mount.ts';
import { whole } from './node.ts';

const probe = z.object({ enabled: whole, threshold_ms: whole, group_id: whole });
const target = z.object({ id: whole, carrier: z.string(), label: z.string(), ip: z.string(), port: whole });

/** What counts for a node that nobody has set up for this. */
const usual = { enabled: 0, threshold_ms: 250, group_id: 1 };

const attempts = 10;
const timeoutMs = 2000;
const pauseMs = 200;
/** So many targets are measured at once. */
const together = 6;
/** What a round takes besides measuring. */
const spareSeconds = 15;

/**
 * How often to measure: as many whole minutes as a round can take when nothing answers. The program on the node works
 * out the same number by itself, so the two have to change together.
 */
export function secondsBetweenRounds(targets: number): number {
  const each = Math.ceil((attempts * timeoutMs + (attempts - 1) * pauseMs) / 1000);
  const measuring = Math.ceil(targets / together) * each;
  return Math.max(1, Math.ceil((measuring + spareSeconds) / 60)) * 60;
}

/** What a node was set up to measure. */
export async function probeOf(db: Unit, nodeId: number, { lock = false } = {}) {
  const query = db
    .selectFrom('tcp_probe')
    .select(['enabled', 'threshold_ms', 'group_id'])
    .where('node_id', '=', nodeId);
  const found = await (lock ? query.forUpdate() : query).executeTakeFirst();
  return found && probe.parse(found);
}

/**
 * Which addresses in China the node measures, and how. The hash stands for all of it. The node sends it back with its
 * results, so that those of older settings are not taken for new ones.
 */
export async function settingsFor(db: Unit, own: z.infer<typeof probe>) {
  const targets = await db
    .selectFrom('tcp_probe_target')
    .select(['id', 'carrier', 'label', 'ip', 'port'])
    .where('group_id', '=', own.group_id)
    .orderBy('id')
    .execute();
  const settings = {
    enabled: own.enabled !== 0,
    threshold_ms: own.threshold_ms,
    interval_seconds: secondsBetweenRounds(targets.length),
    timeout_ms: timeoutMs,
    attempts,
    targets: targets.map((row) => target.parse(row)),
  };
  return { ...settings, config_hash: createHash('sha256').update(toPhpJson(settings)).digest('hex') };
}
export type ProbeSettings = Awaited<ReturnType<typeof settingsFor>>;

const uncached = (data: PhpValue) => json({ ret: 1, data }, { headers: [['Cache-Control', 'no-store']] });

/** GET /mod_mu/nodes/{id}/tcp-probe: what the node measures. */
export async function probeSettings({ params: { id = '' }, db }: NodeCall) {
  const node = await db.selectFrom('node').select('id').where('id', '=', id).where('type', '=', 1).executeTakeFirst();
  if (!node) return uncached({ enabled: false });
  return uncached(await settingsFor(db, (await probeOf(db, Number(node.id))) ?? usual));
}
