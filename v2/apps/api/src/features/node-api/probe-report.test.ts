import { testDatabase } from '@panel/db/testing';
import { beforeEach, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { testApp, testRedis } from '../../testing/harness.ts';
import { nodeApi } from './index.ts';

const { database } = await testDatabase();
const db = database.unit();
const panel = testApp({ features: [nodeApi], redis: await testRedis(), database });
const now = panel.clock.now().getTime() / 1000;

const target = (id: number, group_id = 1) => ({
  id,
  carrier: 'telecom',
  label: `label ${id}`,
  ip: '192.0.2.1',
  port: 80 + id,
  group_id,
});

beforeEach(async () => {
  for (const table of ['node', 'tcp_probe', 'tcp_probe_target', 'tcp_probe_round'] as const) {
    await db.deleteFrom(table).execute();
  }
  await db.insertInto('node').values({ id: 1n, name: 'one', password: '1' }).execute();
  await db.insertInto('tcp_probe').values({ node_id: 1, enabled: 1 }).execute();
  await db
    .insertInto('tcp_probe_target')
    .values([target(1), target(2)])
    .execute();
  panel.realTime.advance(60_000);
});

const address = (id = '1'): string =>
  `/mod_mu/nodes/${id}/tcp-probe?key=${encodeURIComponent('the node key of the tests')}`;
const headers = { host: 'panel.example.com' };
const send = async (body: string | Uint8Array<ArrayBuffer>, id?: string): Promise<string> => {
  const answer = await panel.app.request(address(id), { method: 'POST', headers, body });
  const { msg } = z.object({ msg: z.string() }).parse(await answer.json());
  return `${answer.status} ${msg}`;
};
const hash = async (): Promise<string> =>
  z
    .object({ data: z.object({ config_hash: z.string() }) })
    .parse(await (await panel.app.request(address(), { headers })).json()).data.config_hash;

const worked = Array<unknown>(10).fill({ latency_ms: 20, error: null });
const failed = Array<unknown>(10).fill({ latency_ms: null, error: 'timeout' });
const round = async (samples: readonly unknown[], measured_at = now, more: object = {}): Promise<string> =>
  JSON.stringify({
    config_hash: await hash(),
    measured_at,
    results: [
      { target_id: 2, samples },
      { target_id: 1, samples },
    ],
    ...more,
  });
const statuses = async (): Promise<string[]> => {
  const rows = await db.selectFrom('tcp_probe_round').select('states').orderBy('minute').execute();
  const state = z.object({ telecom: z.object({ raw: z.string(), status: z.string(), streak: z.int() }) });
  return rows.map(({ states }) => Object.values(state.parse(JSON.parse(states)).telecom).join(' '));
};
const taken = '200 已接收';

test('a round is kept with what belongs to it, and nothing else that was sent', async () => {
  const samples = [{ latency_ms: 20.5, error: null, note: 'x' }, ...worked.slice(1)];
  expect(await send(await round(samples, now, { more: 1 }))).toBe(taken);
  const [row] = await db.selectFrom('tcp_probe_round').selectAll().execute();
  const kept = `[{"latency_ms":20.5,"error":null}${',{"latency_ms":20,"error":null}'.repeat(9)}]`;
  expect(row).toMatchObject({
    node_id: 1,
    minute: Math.floor(now / 60),
    measured_at: now,
    config_hash: await hash(),
    results: `[{"target_id":2,"carrier":"telecom","label":"label 2","samples":${kept}},{"target_id":1,"carrier":"telecom","label":"label 1","samples":${kept}}]`,
  });
  const nothing =
    '{"raw":"gray","status":"gray","streak":1,"success":0,"attempts":0,"latency_ms":null,"targets":0,"interval_seconds":60}';
  const green =
    '{"raw":"green","status":"gray","streak":1,"success":20,"attempts":20,"latency_ms":20,"targets":2,"interval_seconds":60}';
  expect(row?.states).toBe(`{"telecom":${green},"unicom":${nothing},"mobile":${nothing}}`);
});

test('the status follows rounds that come one minute after the other, and starts again after a gap', async () => {
  for (const [minutes, samples] of [
    [0, worked],
    [1, worked],
    [2, failed],
    [4, failed],
  ] as const) {
    panel.clock.advance(minutes * 60_000);
    expect(await send(await round(samples, now + minutes * 60))).toBe(taken);
    panel.clock.advance(-minutes * 60_000);
  }
  expect(await statuses()).toEqual(['green gray 1', 'green green 2', 'red green 1', 'red gray 1']);
});

test('a report that comes twice, late, or many times at once is one round', async () => {
  const report = await round(worked);
  expect(new Set(await Promise.all(Array.from({ length: 20 }, () => send(report))))).toEqual(new Set([taken]));
  expect(await send(await round(failed, now - 60))).toBe(taken);
  expect(await statuses()).toEqual(['green gray 1']);
});

describe('refuses', () => {
  const [first, ...others] = worked;
  const withSample = (sample: unknown) => () => round([sample, ...others]);
  test.each<[string, () => Promise<string>, string]>([
    ['what is no list and no object', () => Promise.resolve('1'), '422 报告格式错误'],
    ['what is no JSON', () => Promise.resolve('{'), '422 Syntax error'],
    ['more than 15 levels', () => Promise.resolve('['.repeat(16) + ']'.repeat(16)), '422 Maximum stack depth exceeded'],
    ['other settings', () => round(worked, now, { config_hash: 'x' }), '422 检测配置已更新，请重新获取配置'],
    ['a time in the future', () => round(worked, now + 31), '422 检测时间无效，请同步节点时钟'],
    ['a time that is too old', () => round(worked, now - 121), '422 检测时间无效，请同步节点时钟'],
    ['a time with a fraction', () => round(worked, now + 0.5), '422 检测时间无效，请同步节点时钟'],
    ['a target left out', () => round(worked, now, { results: [{ target_id: 1 }] }), '422 必须上报全部已配置目标'],
    [
      'a target that is there twice',
      () => round(worked, now, { results: Array(2).fill({ target_id: 1, samples: worked }) }),
      '422 目标不存在或重复',
    ],
    ['too few samples', () => round(others), '422 每个目标需要 10 次检测结果'],
    ['a sample without an error', withSample({ latency_ms: 1 }), '422 检测样本格式错误'],
    ['a time below zero', withSample({ latency_ms: -1, error: null }), '422 连接耗时无效'],
    ['a time that is too long', withSample({ latency_ms: 2500.1, error: null }), '422 连接耗时无效'],
    ['a time that is a text', withSample({ latency_ms: '1', error: null }), '422 连接耗时无效'],
    ['an error nobody knows', withSample({ latency_ms: null, error: 'x' }), '422 连接错误类型无效'],
    ['an error with a time', withSample({ latency_ms: 1, error: 'timeout' }), '422 连接错误类型无效'],
  ])('%s', async (_, report, answer) => {
    expect(first).toBeDefined();
    expect(await send(await report())).toBe(answer);
    expect(await statuses()).toEqual([]);
  });

  test('a node that measures nothing, or that is none', async () => {
    const report = await round(worked);
    await db.updateTable('tcp_probe').set({ enabled: 0 }).execute();
    expect(await send(report)).toBe('422 节点未开启回国检测');
    expect(await send(report, '9')).toBe('404 节点不可用');
  });

  test('what is too long; more targets, in any group, allow more', async () => {
    const report = await round(worked);
    const padded = (length: number): string => report.padEnd(length);
    expect(await send(padded(32_769))).toBe('413 报告过大');
    expect(await send(padded(32_768))).toBe(taken);
    await db
      .insertInto('tcp_probe_target')
      .values(Array.from({ length: 30 }, (_, at) => target(at + 3, 2)))
      .execute();
    expect(await send(padded(33 * 1024))).toBe(taken);
    expect(await send(padded(33 * 1024 + 1))).toBe('413 报告过大');
    // more than any report to this interface may be
    expect(await send(new Uint8Array(8 * 1024 * 1024 + 1))).toBe('413 报告过大');
  });
});
