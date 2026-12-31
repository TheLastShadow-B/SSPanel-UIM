import { carriers, readingOf, settle, type ProbeResult, type ProbeSample, type ProbeState } from '@panel/core';
import { transaction, type Unit } from '@panel/db';
import {
  decodePhpJson,
  phpArrayList,
  PhpDecodeError,
  PhpFloat,
  phpFloat,
  PhpMap,
  phpTime,
  toPhpJson,
  type PhpValue,
} from '@panel/legacy';
import { z } from 'zod';
import { ProblemError } from '../../errors/problem.ts';
import { done, refused } from './answer.ts';
import type { NodeCall } from './mount.ts';
import { int64 } from './node.ts';
import { probeOf, settingsFor, type ProbeSettings } from './probe-settings.ts';

/** The report is not taken, and the node is told why. */
class Refused extends Error {}

const smallestLimit = 32_768;
const bytesForEach = 1024;

/** The bytes of a report. What it may be long grows with the number of targets there are, for all nodes together. */
async function readReport({ body, db }: NodeCall): Promise<Uint8Array | undefined> {
  const { targets } = z.object({ targets: int64 }).parse(
    await db
      .selectFrom('tcp_probe_target')
      .select((table) => table.fn.countAll<string>().as('targets'))
      .executeTakeFirst(),
  );
  try {
    const bytes = await body();
    return bytes.length > Math.max(smallestLimit, bytesForEach + bytesForEach * Number(targets)) ? undefined : bytes;
  } catch (error) {
    // more than any report to this interface may be
    if (error instanceof ProblemError && error.code === 'body_too_large') return undefined;
    throw error;
  }
}

/** What is behind this name of an array. Null when there is none, or when it is no array. */
const at = (value: PhpValue | undefined, name: string): PhpValue =>
  (value instanceof PhpMap ? value.get(name) : undefined) ?? null;

const isInt = (value: PhpValue): value is number | bigint => typeof value === 'number' || typeof value === 'bigint';

const failures = ['timeout', 'refused', 'unreachable', 'other'] as const;
/** A connection may take so much longer than the time that the node is told to wait. */
const spareMs = 500;

function sampleOf(sample: PhpValue, timeoutMs: number): { readonly sample: ProbeSample; readonly latency: PhpValue } {
  if (!(sample instanceof PhpMap && sample.has('error') && sample.has('latency_ms'))) {
    throw new Refused('检测样本格式错误');
  }
  const [error, latency] = [at(sample, 'error'), at(sample, 'latency_ms')];
  if (error === null) {
    const latencyMs = latency instanceof PhpFloat ? latency.value : isInt(latency) ? Number(latency) : Number.NaN;
    if (!(latencyMs >= 0 && latencyMs <= timeoutMs + spareMs)) throw new Refused('连接耗时无效');
    return { sample: { latencyMs, error }, latency };
  }
  const failure = failures.find((name) => name === error);
  if (failure === undefined || latency !== null) throw new Refused('连接错误类型无效');
  return { sample: { latencyMs: null, error: failure }, latency };
}

interface Round {
  readonly measuredAt: number;
  readonly results: readonly ProbeResult[];
  /** The same as they are stored: only what belongs to a report, whatever else was sent. */
  readonly stored: PhpValue;
}

/** Compares a report with what the node was told to measure. The first thing that is wrong is what the node hears. */
function readRound(report: PhpValue, settings: ProbeSettings, now: number): Round {
  if (at(report, 'config_hash') !== settings.config_hash) throw new Refused('检测配置已更新，请重新获取配置');

  const measuredAt = at(report, 'measured_at');
  const oldest = now - Math.max(120, settings.interval_seconds + 30);
  if (!isInt(measuredAt) || measuredAt < oldest || measuredAt > now + 30) {
    throw new Refused('检测时间无效，请同步节点时钟');
  }

  const reported = phpArrayList(at(report, 'results'));
  if (reported?.length !== settings.targets.length) throw new Refused('必须上报全部已配置目标');

  const missing = new Map(settings.targets.map((target) => [target.id, target]));
  const results = reported.map((result) => {
    const id = at(result, 'target_id');
    const target = isInt(id) ? missing.get(Number(id)) : undefined;
    if (!target) throw new Refused('目标不存在或重复');
    missing.delete(target.id);

    const samples = phpArrayList(at(result, 'samples'));
    if (samples?.length !== settings.attempts) throw new Refused(`每个目标需要 ${settings.attempts} 次检测结果`);
    return { target, samples: samples.map((sample) => sampleOf(sample, settings.timeout_ms)) };
  });
  return {
    measuredAt: Number(measuredAt),
    results: results.map(({ target, samples }) => ({
      carrier: target.carrier,
      samples: samples.map(({ sample }) => sample),
    })),
    stored: results.map(({ target, samples }) => ({
      target_id: target.id,
      carrier: target.carrier,
      label: target.label,
      samples: samples.map(({ sample: { error }, latency }) => ({ latency_ms: latency, error })),
    })),
  };
}

const colour = z.enum(['green', 'yellow', 'red', 'gray']);
const state = z.object({ raw: colour, status: colour, streak: z.int().min(0) });
const lastRound = z.object({ minute: z.int(), config_hash: z.string(), states: z.string() });

/** What the round before ended with, for each carrier. */
function statesOf(json: string): ReadonlyMap<string, ProbeState> {
  const states = decodePhpJson(json);
  if (!(states instanceof PhpMap)) return new Map();
  return new Map(
    [...states].map(([carrier, value]) => [
      carrier,
      state.parse({ raw: at(value, 'raw'), status: at(value, 'status'), streak: at(value, 'streak') }),
    ]),
  );
}

/** Books a round, unless it is not newer than the last one: a report that comes twice or late changes nothing. */
async function bookRound(trx: Unit, nodeId: number, report: PhpValue, now: number): Promise<void> {
  // reports of the same node wait for each other here
  const probe = await probeOf(trx, nodeId, { lock: true });
  if (!probe || probe.enabled === 0) throw new Refused('节点未开启回国检测');
  const settings = await settingsFor(trx, probe);
  const { measuredAt, results, stored } = readRound(report, settings, now);

  const minute = Math.floor(measuredAt / 60);
  const found = await trx
    .selectFrom('tcp_probe_round')
    .select(['minute', 'config_hash', 'states'])
    .where('node_id', '=', nodeId)
    .orderBy('minute', 'desc')
    .limit(1)
    .executeTakeFirst();
  const last = found && lastRound.parse(found);
  if (last && minute <= last.minute) return;

  const goesOn = last?.config_hash === settings.config_hash && minute === last.minute + settings.interval_seconds / 60;
  const before = goesOn ? statesOf(last.states) : new Map<string, ProbeState>();
  const states = Object.fromEntries(
    carriers.map((carrier) => {
      const reading = readingOf(results, carrier, settings.threshold_ms);
      const { raw, status, streak } = settle(reading.raw, before.get(carrier));
      return [
        carrier,
        {
          raw,
          status,
          streak,
          success: reading.success,
          attempts: reading.attempts,
          latency_ms: reading.latencyMs === undefined ? null : phpFloat(reading.latencyMs),
          targets: reading.targets,
          interval_seconds: settings.interval_seconds,
        },
      ];
    }),
  );
  await trx
    .insertInto('tcp_probe_round')
    .values({
      node_id: nodeId,
      minute,
      measured_at: measuredAt,
      config_hash: settings.config_hash,
      results: toPhpJson(stored),
      states: toPhpJson(states),
    })
    .execute();
}

/** One more than the levels that a report may have. */
const depth = 16;

/** POST /mod_mu/nodes/{id}/tcp-probe: how the addresses in China answered the node. */
export async function probeReport(call: NodeCall) {
  const { params, db, services } = call;
  const node = await db
    .selectFrom('node')
    .select('id')
    .where('id', '=', params['id'] ?? '')
    .where('type', '=', 1)
    .executeTakeFirst();
  if (!node) return refused('节点不可用', 404);

  const bytes = await readReport(call);
  if (!bytes) return refused('报告过大', 413);
  try {
    const report = decodePhpJson(bytes, { depth });
    if (!(report instanceof PhpMap || Array.isArray(report))) throw new Refused('报告格式错误');
    const now = phpTime(services.clock.now());
    await transaction(db, (trx) => bookRound(trx, Number(node.id), report, now), { retryDeadlocks: 3 });
  } catch (error) {
    if (error instanceof Refused || error instanceof PhpDecodeError) return refused(error.message, 422);
    throw error;
  }
  return done('已接收');
}
