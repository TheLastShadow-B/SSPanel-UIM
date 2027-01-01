import { setTimeout as wait } from 'node:timers/promises';
import { bookOf, checkAccounts, checkHours, rateOf, total, type Accounts } from './books.ts';
import { ownCustomer, people } from './customers.ts';
import { probing } from './data.ts';
import { environment } from './environment.ts';
import { allExchanges } from './front.ts';
import { nodes, type TestNode } from './nodes.ts';
import { period } from './programs.ts';
import { blame, found, nodeProblems, point, sql } from './steps.ts';
import { customerCalled, deviceNode, wayOf } from './ways.ts';

/** What the panel said first and last to each question of each node, where it did not only say that nothing is new. */
export function keepAnswers(): void {
  for (const { node, what, status, answer } of allExchanges()) {
    // the kinds that are tried by themselves come and go as they like
    if (!what.startsWith('GET ') || node > nodes.length || ![200, 400, 401, 403, 500].includes(status)) continue;
    const question = `${what}${node > 0 ? ` for node ${node}` : ''}`;
    found.answers[`first ${question}`] ??= `${status} ${answer}`;
    found.answers[`last ${question}`] = `${status} ${answer}`;
  }
}

/** Whether the accounts of the customers fit what the nodes reported. */
export async function books(): Promise<void> {
  const [accounts, hours] = await sql(async (session) => [await checkAccounts(session), await checkHours(session)]);
  const atOnce = ({ atOnce: some }: Accounts): readonly string[] => (environment.side === 'new' ? some : []);
  if (environment.side === 'old' && accounts.atOnce.length > 0) {
    found.notes.push(
      `only the new panel is held to this, see v2/docs/node-program.md: for ${accounts.atOnce.length} customers whom several nodes reported at the same moment the account and the reports differ, such as ${accounts.atOnce[0] ?? ''}`,
    );
  }
  const nobody = accounts.customers === 0 ? ['no traffic was reported'] : [];
  point(
    'books',
    [...nobody, ...accounts.problems, ...atOnce(accounts)],
    `${accounts.customers} customers, to the byte`,
  );
  point('hours', [...nobody, ...hours.problems, ...atOnce(hours)], `${hours.customers} customers, to the byte`);
}

const size = (bytes: number): string => `${(bytes / 1e6).toFixed(2)} MB`;

/** What is in the database about each node at the end. */
export async function nodesAtTheEnd(): Promise<void> {
  const { beats, seen, hits, probes } = await sql(async (session) => ({
    beats: await session.rows('SELECT id, node_heartbeat, online_user FROM node'),
    seen: await session.rows('SELECT user_id, node_id, CAST(ip AS CHAR) AS ip FROM online_log'),
    hits: await session.rows('SELECT user_id, node_id, list_id, COUNT(*) AS times FROM detect_log GROUP BY 1, 2, 3'),
    probes: await session.rows('SELECT node_id, results FROM tcp_probe_round'),
  }));
  for (const { id, twoOrOne } of [
    { id: people.twoDevices.id, twoOrOne: [environment.clientAddressV6, environment.secondAddressV6] },
    { id: people.oneDevice.id, twoOrOne: [environment.clientAddressV6] },
  ]) {
    const addresses = new Set(seen.filter((row) => Number(row['user_id']) === id).map((row) => row['ip']));
    for (const address of twoOrOne) {
      if (!addresses.has(address)) blame(deviceNode, `${address} of ${customerCalled(id)}, is not in online_log`);
    }
  }

  const problemsOfKept: string[] = [];
  for (const node of nodes) {
    const own = wayOf(ownCustomer(node.id), node);
    const beat = Number(beats.find((row) => Number(row['id']) === node.id)?.['node_heartbeat'] ?? 0) * 1000;
    if (beat < Date.now() - 3 * period * 1000) blame(node, 'did not check in');
    const book = bookOf(node);
    if (book.reports === 0) blame(node, 'reported no traffic');
    for (const problem of book.problems) {
      blame(node, problem);
      problemsOfKept.push(`${node.name}: ${problem}`);
    }
    const address = own.program === 'xray' ? environment.xrayAddress : environment.clientAddress;
    const isSeen = seen.some(
      (row) =>
        Number(row['user_id']) === own.customer &&
        Number(row['node_id']) === node.id &&
        row['ip'] === `::ffff:${address}`,
    );
    if (!isSeen) blame(node, `the address ${address} is not in online_log`);
    const isHit = hits.some(
      (row) =>
        Number(row['user_id']) === people.ruleBreaker.id &&
        Number(row['node_id']) === node.id &&
        Number(row['list_id']) === 2,
    );
    if (!isHit) blame(node, 'the rule is not in detect_log');
    const problems = nodeProblems.get(node.id) ?? [];
    const rate = rateOf(node, Date.now()).toFixed(2);
    found.nodes[node.id] = {
      ok: problems.length === 0,
      said:
        problems.length > 0
          ? problems.join('; ')
          : `checked in, ${book.reports} reports, ${size(total(book.fetched))} fetched, reported with ${total(book.reported) - total(book.fetched)} bytes more, x ${rate}, address and rule written down`,
    };
  }
  point('kept', problemsOfKept, 'what was fetched and what was reported fit for every customer on every node');

  // an attempt that reached the target has no error
  const reached = probes.filter((row) => String(row['results']).includes('"error":null'));
  const missing = probing.filter(({ id }) => !reached.some((row) => Number(row['node_id']) === id));
  point(
    'probes',
    missing.map(({ name }) => `${name} did not`),
    `${reached.length} rounds of ${probing.length} nodes that reached the target`,
  );
}

/** The nodes measure once a minute, each at a second of its own, which can be one in which the panel was away. */
export async function measured(): Promise<void> {
  const end = Date.now() + 75_000;
  const hasSaid = ({ id }: TestNode): boolean =>
    allExchanges().some(({ node, what, status }) => node === id && what === 'POST nodes/tcp-probe' && status === 200);
  while (Date.now() < end && !probing.every(hasSaid)) await wait(500);
}
