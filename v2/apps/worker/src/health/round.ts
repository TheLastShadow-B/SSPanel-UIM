import {
  awakeSince,
  diagnose,
  faultName,
  follow,
  healthTimes,
  isUnstable,
  listen,
  type Diagnosis,
  type FaultName,
  type Finding,
  type Judgement,
  type Listening,
} from '@panel/core';
import { transaction, type Unit } from '@panel/db';
import type { Log } from '@panel/program';
import { z } from 'zod';
import { readCarriers, readFacts, rowId, seenBy, type Facts, type OpenFault } from './reading.ts';
import type { Missed } from '../unheard.ts';
import { keepUntold, storeMessages, type Ended, type News } from './telling.ts';

const listeningRow = z.object({ round_at: z.int(), since: z.int(), nodes_since: z.int(), deaf_since: z.int() });

/** Waits until no other worker is at it, and keeps them out until the transaction ends. */
async function lockRounds(db: Unit): Promise<Listening> {
  const read = () =>
    db
      .selectFrom('health_round')
      .select(['round_at', 'since', 'nodes_since', 'deaf_since'])
      .where('id', '=', 1)
      .forUpdate()
      .executeTakeFirst();
  let row = await read();
  if (!row) {
    await db.insertInto('health_round').ignore().values({ id: 1 }).execute();
    row = await read();
  }
  const { round_at, since, nodes_since, deaf_since } = listeningRow.parse(row);
  return { roundAt: round_at, since, nodesSince: nodes_since, deafSince: deaf_since };
}

/** Notes since when each watcher speaks without falling silent. */
async function noteAwake(db: Unit, facts: Facts, now: number): Promise<Facts> {
  const watchers = facts.watchers.map((one) => ({ ...one, awakeSince: awakeSince(one.awakeSince, { ...one, now }) }));
  for (const [index, { id, awakeSince: since }] of watchers.entries()) {
    if (since === facts.watchers[index]?.awakeSince) continue;
    await db.updateTable('health_watcher').set({ awake_since: since }).where('id', '=', id).execute();
  }
  const off = facts.off.map(({ id }) => id);
  if (off.length > 0) {
    await db
      .updateTable('health_watcher')
      .set({ awake_since: 0 })
      .where('id', 'in', off)
      .where('awake_since', '<>', 0)
      .execute();
  }
  return { ...facts, watchers };
}

/**
 * Notes for how long it could not be decided where each of these nodes fails, so that nobody waits for it for ever. That
 * counts only while the same trouble lasts. When a fault of a node is open it was decided, and nobody waited in vain.
 */
async function noteHeld(
  db: Unit,
  held: readonly number[],
  {
    facts: { held: before, tests },
    passed,
    now,
    open: faults,
  }: {
    readonly facts: Facts;
    readonly passed: number;
    readonly now: number;
    readonly open: readonly OpenFault[];
  },
): Promise<void> {
  const broken = new Set(faults.flatMap(({ place, subject }) => (place === 'panel' ? [] : [subject])));
  const isKnown = (node: number): boolean => broken.has(`node:${node}`);
  const { sameTrouble } = healthTimes;
  const over = [...before.keys()].filter(isKnown).map(String);
  await db
    .deleteFrom('health_held')
    .where((row) =>
      row.or([
        row('held_at', '<', now - sameTrouble),
        row('held_at', '>', now + sameTrouble),
        ...(over.length > 0 ? [row('node_id', 'in', over)] : []),
      ]),
    )
    .execute();
  const nodes = held.filter((node) => !isKnown(node));
  if (nodes.length === 0) return;
  const rows = nodes.map((node) => {
    const failing = tests.filter((test) => test.node === node && test.failures > 0).map(({ since }) => since);
    const { seconds, beganAt } = before.get(node) ?? { seconds: 0, beganAt: Math.min(now, ...failing) };
    return { node_id: BigInt(node), seconds: seconds + passed, began_at: beganAt, held_at: now };
  });
  await db.replaceInto('health_held').values(rows).execute();
}

/** What a fault is called when it begins: a node and a watcher can be gone when somebody reads about it. */
function nameOf({ subject }: Finding, { nodes, watchers }: Facts): string {
  const [kind, rest = ''] = subject.split(/:(.*)/s);
  if (kind === 'entry') return rest;
  const named = kind === 'node' ? nodes : kind === 'watcher' ? watchers : [];
  return named.find(({ id }) => id === Number(rest))?.name ?? '';
}

/** When a fault began: with the first failure of the same trouble, also when it worked again in between. */
function beginningOf({ place, subject, since }: Finding, { held }: Facts): number {
  const trouble = place === 'panel' ? undefined : [...held].find(([node]) => subject === `node:${node}`)?.[1];
  return Math.min(since, trouble?.beganAt ?? since);
}

/** Stores faults that are new, and returns them as they are then. */
async function open(db: Unit, findings: readonly Finding[], facts: Facts, now: number): Promise<OpenFault[]> {
  if (findings.length === 0) return [];
  const before = await db
    .selectFrom('health_fault')
    .select(['subject', 'opened_at'])
    .where('subject', 'in', [...new Set(findings.map(({ subject }) => subject))])
    .where('opened_at', '>', now - healthTimes.hour)
    // one that another one took in did not come and go
    .where('end_reason', '=', 'over')
    .execute();
  const begun = Map.groupBy(before, ({ subject }) => subject);
  const made = findings.map((finding) => ({
    finding,
    name: nameOf(finding, facts),
    beganAt: beginningOf(finding, facts),
    unstable: isUnstable(
      (begun.get(finding.subject) ?? []).map(({ opened_at }) => opened_at),
      now,
    ),
  }));
  await db
    .insertInto('health_fault')
    .values(
      made.map(({ finding, name, beganAt, unstable }) => ({
        place: finding.place,
        subject: finding.subject,
        subject_name: name,
        open_name: faultName(finding),
        unstable: Number(unstable),
        detail: JSON.stringify(finding.detail),
        began_at: beganAt,
        opened_at: now,
      })),
    )
    .execute();
  const rows = await db
    .selectFrom('health_fault')
    .select(['id', 'open_name'])
    .where('open_name', 'in', findings.map(faultName))
    .execute();
  const ids = new Map(rows.map(({ id, open_name }) => [open_name, rowId.parse(id)]));
  return made.map(({ finding, name, beganAt, unstable }) => {
    const id = ids.get(faultName(finding));
    if (id === undefined) throw new Error('a fault that was just stored is not there');
    return {
      ...{ id, place: finding.place, subject: finding.subject, name, unstable, detail: finding.detail },
      ...{ beganAt, openedAt: now, goodNews: null, goodAt: null, messageId: null, remindedAt: null },
      affected: new Map(),
    };
  });
}

/** An open fault after this round, and what the rules say about it. */
interface Judged {
  readonly fault: OpenFault;
  readonly judgement: Judgement;
}

/** Adds nodes to what faults affect. They stay there when they work again, because they were affected. */
async function affect(db: Unit, faults: readonly Judged[], { nodes }: Facts): Promise<readonly Judged[]> {
  const names = new Map(nodes.map(({ id, name }) => [id, name]));
  const grown = faults.map(({ fault, judgement }) => {
    const more =
      judgement.state === 'present' ? judgement.finding.affected.filter((id) => !fault.affected.has(id)) : [];
    return { fault, judgement, more: more.map((id) => [id, names.get(id) ?? ''] as const) };
  });
  const rows = grown.flatMap(({ fault, more }) =>
    more.map(([id, name]) => ({ fault_id: fault.id, node_id: BigInt(id), node_name: name })),
  );
  if (rows.length > 0) await db.insertInto('health_fault_node').values(rows).execute();
  return grown.map(({ fault, judgement, more }) => ({
    fault: more.length > 0 ? { ...fault, affected: new Map([...fault.affected, ...more]) } : fault,
    judgement,
  }));
}

/** A fault never ends before it began. Where the clock was set back in between, the beginning lies ahead, and gives way. */
const endOf = ({ beganAt }: OpenFault, endedAt: number, now: number): number =>
  beganAt > now ? endedAt : Math.max(endedAt, beganAt);

/** Goes on with the faults that are open: each of them stays, or ends. */
async function goOn(
  db: Unit,
  faults: readonly Judged[],
  idOf: (name: FaultName) => string | undefined,
  now: number,
): Promise<{ readonly left: readonly Judged[]; readonly ended: readonly Ended[] }> {
  const left: Judged[] = [];
  const ended: Ended[] = [];
  for (const { fault, judgement } of faults) {
    const { state } = judgement;
    // one that comes and goes is not ended by another one, because then it would begin anew with it
    const takenInBy = state === 'taken_in' && !fault.unstable ? idOf(judgement.by) : undefined;
    const course = follow(fault, state === 'taken_in' ? { state: 'waiting' } : judgement, now);
    const end =
      takenInBy !== undefined
        ? ({ reason: 'taken_in', endedAt: now } as const)
        : state === 'dropped'
          ? ({ reason: judgement.reason, endedAt: now } as const)
          : course.endedAt !== null
            ? ({ reason: 'over', endedAt: endOf(fault, course.endedAt, now) } as const)
            : undefined;
    const detail = state === 'present' ? judgement.finding.detail : fault.detail;
    const text = JSON.stringify(detail);
    const isNew =
      course.goodNews !== fault.goodNews || course.goodAt !== fault.goodAt || text !== JSON.stringify(fault.detail);
    if (end || isNew) {
      await db
        .updateTable('health_fault')
        .set({
          good_news: course.goodNews === null ? null : BigInt(course.goodNews),
          good_at: course.goodAt,
          detail: text,
          ...(end && { open_name: null, ended_at: end.endedAt, end_reason: end.reason }),
          ...(end && { began_at: Math.min(fault.beganAt, end.endedAt) }),
          ...(takenInBy !== undefined && { taken_in_by: takenInBy }),
        })
        .where('id', '=', fault.id)
        .execute();
    }
    if (end) ended.push({ fault, ...end, takenInBy });
    else left.push({ fault: { ...fault, ...course, detail }, judgement });
  }
  return { left, ended };
}

/** A fault that comes and goes stands for everything that is wrong with the same thing. */
function newOnes({ findings }: Diagnosis, open: readonly OpenFault[]): Finding[] {
  const known = new Set<FaultName>(open.map(faultName));
  const comesAndGoes = new Set(open.filter(({ unstable }) => unstable).map(({ subject }) => subject));
  return [...findings.values()].filter((one) => !known.has(faultName(one)) && !comesAndGoes.has(one.subject));
}

/** What a round has noticed besides the faults. */
export interface Looked {
  readonly now: number;
  /** What would have been told if there were somebody to hear it. */
  readonly missed: Missed;
  readonly listening: Listening;
  /** The newest check-in of a node; 0 when there was none. */
  readonly newestCheckIn: number;
}

/**
 * One look at everything: faults begin, go on and end, and what the operator is to hear of them is stored together with
 * that. All of it happens or nothing, and never in two workers at once. `isTold`: whether there is anybody to hear it.
 */
export async function doRound(
  db: Unit,
  {
    now: readNow,
    log,
    zone,
    isTold,
  }: { readonly now: () => number; readonly log: Log; readonly zone: string; readonly isTold: boolean },
): Promise<Looked> {
  const carriers = await readCarriers(db, readNow());
  return transaction(
    db,
    async (trx) => {
      const before = await lockRounds(trx);
      // it may have waited for another worker, and the time went on
      const now = readNow();
      const facts = await noteAwake(trx, await readFacts(trx, { now, log }), now);
      const checkIns = facts.nodes.flatMap(({ visible, lastCheckIn }) =>
        visible && lastCheckIn > 0 ? [lastCheckIn] : [],
      );
      const listening = listen(before, { now, checkIns });
      const diagnosis = diagnose(seenBy(facts, { now, listening, carriers }));
      const begun = await open(trx, newOnes(diagnosis, facts.open), facts, now);
      const all = [...facts.open, ...begun];
      const passed = Math.min(Math.max(now - before.roundAt, 0), healthTimes.look);
      await noteHeld(trx, diagnosis.held, { facts, passed, now, open: all });
      const judged = await affect(
        trx,
        all.map((fault) => ({ fault, judgement: diagnosis.judge(fault) })),
        facts,
      );
      const idOf = (name: FaultName): string | undefined => {
        const taker = diagnosis.findings.get(name);
        const exact = all.find((fault) => faultName(fault) === name);
        return (exact ?? all.find(({ subject, unstable }) => unstable && subject === taker?.subject))?.id;
      };
      const { left, ended } = await goOn(trx, judged, idOf, now);
      const news: News = { left, ended, isSettling: diagnosis.isSettling, facts, now, zone };
      const missed = isTold ? {} : await keepUntold(trx, news);
      if (isTold) await storeMessages(trx, news);

      await trx
        .updateTable('health_round')
        .set({
          ...{ round_at: now, since: listening.since },
          ...{ nodes_since: listening.nodesSince, deaf_since: listening.deafSince },
        })
        .where('id', '=', 1)
        .execute();
      return { now, missed, listening, newestCheckIn: checkIns.reduce((last, at) => Math.max(last, at), 0) };
    },
    { retryDeadlocks: 2 },
  );
}
