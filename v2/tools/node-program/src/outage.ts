import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { setTimeout as wait } from 'node:timers/promises';
import { untilReported } from './books.ts';
import { isUnchanged } from './changes.ts';
import { ownCustomer, people } from './customers.ts';
import { environment, inFolder } from './environment.ts';
import { fetchThrough } from './fetch.ts';
import { allExchanges, panelName } from './front.ts';
import { nodes } from './nodes.ts';
import { found, point, say, seconds, sql, tryAll } from './steps.ts';
import { forbiddenName } from './target.ts';
import { until } from './waiting.ts';
import { wayOf, waysOf } from './ways.ts';

/** Whether anything answers in the place of the panel. */
export const isPanelThere = (): Promise<true | undefined> =>
  new Promise((resolve) => {
    request({
      ...environment.panel,
      agent: false,
      path: '/mod_mu/func/ping',
      headers: { host: panelName },
      timeout: 2000,
    })
      .once('response', (answer) => {
        answer.resume();
        resolve((answer.statusCode ?? 500) < 500 ? true : undefined);
      })
      .once('timeout', () => {
        resolve(undefined);
      })
      .once('error', () => {
        resolve(undefined);
      })
      .end();
  });

const away = { from: 0, to: 0 };
/** The nodes need a while to notice that the panel is back: what they began before that still fails. */
export const wasAway = (at: number): boolean => at >= away.from - 1000 && at <= away.to + 8000;

/** The panel is stopped, customers go on, and it comes back. */
export async function outage(): Promise<void> {
  const own = nodes.map((node) => wayOf(ownCustomer(node.id), node));
  const { ruleBreaker } = people;
  const hits = (): Promise<number> =>
    sql(async (session) => Number(await session.value('SELECT COUNT(*) FROM detect_log')));
  const before = await hits();
  away.from = Date.now();
  writeFileSync(inFolder('panel', 'stop'), '');
  await until('the panel has stopped', 20, () => existsSync(inFolder('panel', 'stopped')) || undefined);
  const since = Date.now();
  say('the panel is stopped');
  const first = await tryAll(own, 'pass');
  await Promise.all(
    waysOf(ruleBreaker.id)
      .filter(isUnchanged)
      .map(({ door }) => fetchThrough(door, { up: 100, down: 100, patience: 1000, name: forbiddenName })),
  );
  const reports = (node: number): readonly number[] =>
    allExchanges()
      .filter((one) => one.node === node && one.at >= since && one.what === 'POST users/traffic')
      .map(({ status }) => status);
  const failed = (node: number): boolean => reports(node).some((status) => status !== 200);
  const hasReported = (node: number): boolean => reports(node).includes(200);
  await until(
    'every node failed to report its traffic',
    30,
    () => nodes.every(({ id }) => failed(id)) || undefined,
    () =>
      `without ${nodes
        .filter(({ id }) => !failed(id))
        .map(({ name }) => name)
        .join(', ')}`,
  );
  const second = await tryAll(own, 'pass');
  // XrayR tries a report four times. Those that began before this traffic have to be over, or they would be taken for it
  await wait(2500);
  rmSync(inFolder('panel', 'stop'));
  await until('the panel is back', 30, isPanelThere);
  away.to = Date.now();
  say(`the panel was away for ${seconds(away.to - away.from)}`);
  const third = await Promise.all(
    own.map(async (way) => {
      // one that never does is found when the books are compared
      const end = Date.now() + 15_000;
      while (Date.now() < end && !hasReported(way.node.id)) await wait(50);
      return tryAll([way], 'pass');
    }),
  );
  await untilReported(4);

  point(
    'away',
    [...first, ...second, ...third.flat()],
    `${nodes.length} nodes carried traffic twice, each failed to report it, and carried more when the panel was back`,
  );
  const cut = allExchanges().filter(({ status, reached, what }) => status === 0 && reached && what.startsWith('POST'));
  if (cut.length > 0) found.notes.push(`${cut.length} reports were cut off when the panel stopped`);
  const lost = waysOf(ruleBreaker.id).filter(isUnchanged).length;
  const kept = (await hits()) - before;
  found.notes.push(
    `while the panel was away ${lost} times a rule was broken, and ${kept} of these are in detect_log: XrayR says it once, and forgets it when the panel does not answer`,
  );
}
