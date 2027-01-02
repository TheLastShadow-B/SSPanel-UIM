import { describe, expect, test } from 'vitest';
import { diagnose, type Diagnosis, type Seen, type Tested } from './diagnosis.ts';
import { times } from './times.ts';

// A round of the watchers begins at `t`, and it is 28 seconds into it.
const t = 1_800_000_000;
const now = t + 28;
const [inside, abroad] = [1, 2];
const e1 = '192.0.2.1';
const e2 = '192.0.2.2';

/** One result: it works all day, it fails since the beginning of this round, or what the test says. */
function cell(watcher: number, node: number, entry: string, how: 'works' | 'fails' | Partial<Tested>): Tested {
  const fine = { failures: 0, since: t - 86_400, at: t + 10, round: t, reached: 'page' } as const;
  const more =
    how === 'works'
      ? {}
      : how === 'fails'
        ? { failures: 3, since: t, at: t + 20, reached: 'connection' as const }
        : how;
  return { watcher, node, entry, pages: [null, null], ...fine, ...more };
}

/** A watcher that speaks, and began to do so a minute ago: nobody expects results of it yet. */
const watcherOf = (id: number, more: Partial<Seen['watchers'][number]> = {}): Seen['watchers'][number] => ({
  ...{ id, inChina: id === inside, heardAt: now, onSince: 0, awakeSince: now - 60 },
  ...more,
});

const seen = (more: Partial<Seen> & Pick<Seen, 'tests'>): Seen => ({
  now,
  listening: { since: t - 86_400, nodesSince: t - 86_400 },
  watchers: [watcherOf(inside), watcherOf(abroad)],
  off: [],
  held: new Map(),
  open: [],
  nodes: [1, 2, 3].map((id) => ({ id, visible: true, lastCheckIn: now - 30, carriers: [] })),
  ...more,
});

/** Every result of these nodes through these entries from both watchers, where `broken` says which ones fail. */
const table = (
  nodes: readonly number[],
  entries: readonly string[],
  broken: (watcher: number, node: number, entry: string) => boolean,
): Tested[] =>
  [inside, abroad].flatMap((watcher) =>
    nodes.flatMap((node) =>
      entries.map((entry) => cell(watcher, node, entry, broken(watcher, node, entry) ? 'fails' : 'works')),
    ),
  );
/** Each node has an address of its own. */
const direct = (nodes: readonly number[], broken: (watcher: number, node: number) => boolean): Tested[] =>
  nodes.flatMap((node) => table([node], [`192.0.2.${node + 100}`], broken));

const found = (diagnosis: Diagnosis) => [...diagnosis.findings.keys()].sort();

describe('where a fault is', () => {
  test('nothing is wrong when everything works', () => {
    expect(found(diagnose(seen({ tests: direct([1, 2, 3], () => false) })))).toEqual([]);
  });

  test('a node that fails through every entry and from every place: the node', () => {
    const diagnosis = diagnose(seen({ tests: table([1, 2, 3], [e1, e2], (_, node) => node === 2) }));
    expect(found(diagnosis)).toEqual(['node/node:2']);
    expect(diagnosis.findings.get('node/node:2')).toMatchObject({
      place: 'node',
      subject: 'node:2',
      since: t,
      affected: [2],
      detail: { entries: [e1, e2], watchers: [inside, abroad], reached: 'connection' },
    });
  });

  test('all nodes fail through one entry and work through another: the entry, with all of them affected', () => {
    const diagnosis = diagnose(seen({ tests: table([1, 2, 3], [e1, e2], (_, __, entry) => entry === e1) }));
    expect(found(diagnosis)).toEqual([`entry/entry:${e1}`]);
    expect(diagnosis.findings.get(`entry/entry:${e1}`)).toMatchObject({ affected: [1, 2, 3], since: t });
  });

  test('a node that has only the dead entry is explained by it, and a node that is dead itself is not', () => {
    const tests = [
      ...table([1, 2], [e1, e2], (_, node, entry) => node === 2 || entry === e1),
      ...table([3], [e1], () => true),
      ...direct([4], () => false),
    ];
    const nodes = [1, 2, 3, 4].map((id) => ({ id, visible: true, lastCheckIn: now, carriers: [] }));
    const diagnosis = diagnose(seen({ tests, nodes }));
    expect(found(diagnosis)).toEqual([`entry/entry:${e1}`, 'node/node:2']);
    expect(diagnosis.findings.get(`entry/entry:${e1}`)?.affected).toEqual([1, 3]);
  });

  test('several nodes at one address that all fail: the address', () => {
    const tests = [...table([1, 2], [e1], () => true), ...direct([3], () => false)];
    const diagnosis = diagnose(seen({ tests }));
    expect(found(diagnosis)).toEqual([`entry/entry:${e1}`]);
    expect(diagnosis.findings.get(`entry/entry:${e1}`)?.affected).toEqual([1, 2]);
  });

  test('two nodes that are dead behind two entries: the nodes, because nothing says that both entries are', () => {
    const tests = [...table([1, 2], [e1, e2], () => true), ...direct([3], () => false)];
    expect(found(diagnose(seen({ tests })))).toEqual(['node/node:1', 'node/node:2']);
  });

  test('one node fails through an entry that others get through: the way from the entry to this node', () => {
    const diagnosis = diagnose(
      seen({ tests: table([1, 2, 3], [e1, e2], (_, node, entry) => node === 2 && entry === e1) }),
    );
    expect(found(diagnosis)).toEqual(['entry/node:2']);
    expect(diagnosis.findings.get('entry/node:2')).toMatchObject({ affected: [2], detail: { entries: [e1] } });
  });

  test('a node works from outside of China and not from inside: the way from China', () => {
    const diagnosis = diagnose(seen({ tests: direct([1, 2, 3], (watcher, node) => node === 2 && watcher === inside) }));
    expect(found(diagnosis)).toEqual(['china/node:2']);
    expect(diagnosis.findings.get('china/node:2')?.detail.watchers).toEqual([inside]);
  });

  test('an entry that works from outside of China and for no node from inside: the way from China to it', () => {
    const tests = table([1, 2, 3], [e1, e2], (watcher, _, entry) => watcher === inside && entry === e1);
    const diagnosis = diagnose(seen({ tests }));
    expect(found(diagnosis)).toEqual([`china/entry:${e1}`]);
    expect(diagnosis.findings.get(`china/entry:${e1}`)?.affected).toEqual([1, 2, 3]);
  });

  test('a node that fails only from a place outside of China: the way from there', () => {
    expect(
      found(diagnose(seen({ tests: direct([1, 2, 3], (watcher, node) => node === 2 && watcher === abroad) }))),
    ).toEqual(['watcher/node:2']);
  });

  test('everything fails from one place only: the watcher there, and no node', () => {
    for (const blind of [inside, abroad]) {
      const diagnosis = diagnose(seen({ tests: direct([1, 2, 3], (watcher) => watcher === blind) }));
      expect(found(diagnosis)).toEqual([`watcher/watcher:${blind}`]);
      expect(diagnosis.findings.get(`watcher/watcher:${blind}`)).toMatchObject({
        affected: [],
        detail: { trouble: 'cut_off', alone: false },
      });
    }
  });

  test('what another watcher sees counts while one of them fails at everything', () => {
    const tests = direct([1, 2, 3], (watcher, node) => watcher === inside || node === 2);
    expect(found(diagnose(seen({ tests })))).toEqual(['node/node:2', `watcher/watcher:${inside}`]);
  });

  test('everything fails from the only watcher that there is: the watcher, which nobody can confirm', () => {
    const tests = direct([1, 2, 3], () => true).filter(({ watcher }) => watcher === abroad);
    const diagnosis = diagnose(seen({ tests, watchers: [watcherOf(abroad)] }));
    expect(found(diagnosis)).toEqual([`watcher/watcher:${abroad}`]);
    expect(diagnosis.findings.get(`watcher/watcher:${abroad}`)?.detail).toMatchObject({ alone: true });
  });

  test('everything fails from every place: every node', () => {
    expect(found(diagnose(seen({ tests: direct([1, 2, 3], () => true) })))).toEqual([
      'node/node:1',
      'node/node:2',
      'node/node:3',
    ]);
  });

  test('with one node, a failure is never the watcher', () => {
    const nodes = [{ id: 1, visible: true, lastCheckIn: now, carriers: [] }];
    expect(found(diagnose(seen({ nodes, tests: direct([1], () => true) })))).toEqual(['node/node:1']);
  });

  test('without a word from outside of China, the measurements say whether it is the way or the node', () => {
    const tests = direct([1, 2, 3], (_, node) => node === 2).filter(({ watcher }) => watcher === inside);
    const carriers = (state: 'down' | 'ok') =>
      [1, 2, 3].map((id) => ({
        id,
        visible: true,
        lastCheckIn: now,
        carriers: [state, 'not_tested', state] as const,
      }));
    expect(found(diagnose(seen({ tests, nodes: carriers('down') })))).toEqual(['china/node:2']);
    expect(found(diagnose(seen({ tests, nodes: carriers('ok') })))).toEqual(['node/node:2']);
  });

  test('a measurement alone is no fault, because no customer goes that way', () => {
    const nodes = [1, 2, 3].map((id) => ({ id, visible: true, lastCheckIn: now, carriers: ['down'] as const }));
    expect(found(diagnose(seen({ nodes, tests: direct([1, 2, 3], () => false) })))).toEqual([]);
    expect(found(diagnose(seen({ nodes, tests: [] })))).toEqual([]);
  });

  test('a page that fails through every node while the other one works: the page, and no node', () => {
    const tests = direct([1, 2, 3], () => false).map((one) => ({ ...one, pages: [false, true] as const }));
    const diagnosis = diagnose(seen({ tests }));
    expect(found(diagnosis)).toEqual(['page/page:1']);
    expect(diagnosis.judge({ place: 'page', subject: 'page:2' }).state).toBe('gone');
    const once = tests.map((one, index) => (index === 0 ? { ...one, pages: [true, true] as const } : one));
    expect(found(diagnose(seen({ tests: once })))).toEqual([]);
  });
});

describe('failures in a row', () => {
  const after = (failures: number) =>
    direct([1, 2, 3], () => false).map((one) =>
      one.node === 2 ? cell(one.watcher, 2, one.entry, { failures, since: t, at: t + 20, reached: 'nothing' }) : one,
    );

  test('three are a fault and two are not', () => {
    expect(found(diagnose(seen({ tests: after(3) })))).toEqual(['node/node:2']);
    expect(found(diagnose(seen({ tests: after(2) })))).toEqual([]);
    expect(diagnose(seen({ tests: after(2) })).judge({ place: 'node', subject: 'node:2' }).state).toBe('waiting');
  });
});

describe('results that do not belong to the same time', () => {
  const mine = '192.0.2.102';
  const others = direct([1, 3], () => false);
  const failing = cell(abroad, 2, mine, 'fails');

  test('a watcher that has not tested since the failure began is waited for, until its next round should be over', () => {
    // it worked from China ten seconds before it failed from elsewhere
    const older = cell(inside, 2, mine, { at: t - 10, round: t - times.round });
    const at = (later: number) =>
      diagnose(
        seen({
          now: t + later,
          tests: [...others.map((one) => ({ ...one, at: t + later - 5 })), failing, older],
        }),
      );
    expect(found(at(20))).toEqual([]);
    // it still fails from there, so nothing good that was seen before counts
    expect(at(20).judge({ place: 'node', subject: 'node:2' }).state).toBe('failing');
    expect(at(20).held).toEqual([2]);
    expect(found(at(times.wait - 1))).toEqual([]);
    expect(found(at(times.wait))).toEqual(['node/node:2']);
  });

  test('one that tested after the failure began has its say at once', () => {
    const since = cell(inside, 2, mine, { at: t + 1 });
    expect(found(diagnose(seen({ tests: [...others, failing, since] })))).toEqual(['watcher/node:2']);
  });

  test('the nodes that were not tested yet through an entry are waited for before it is called dead or alive', () => {
    const tests = table([1, 2, 3], [e1, e2], () => false).map((one) => ({
      ...one,
      at: t - 20,
      round: t - times.round,
    }));
    const first = tests.map((one) => (one.node === 1 && one.entry === e1 ? cell(one.watcher, 1, e1, 'fails') : one));
    expect(found(diagnose(seen({ now: t + 25, tests: first })))).toEqual([]);
    const all = table([1, 2, 3], [e1, e2], (_, __, entry) => entry === e1);
    expect(found(diagnose(seen({ now: t + 25, tests: all })))).toEqual([`entry/entry:${e1}`]);
  });

  test('an entry is not called dead while it is not known whether its nodes work through another one', () => {
    // all entries have died, and the watchers have only found out about the first
    const tests = table([1, 2, 3], [e1, e2], () => false).map((one) =>
      one.entry === e1 ? cell(one.watcher, one.node, e1, 'fails') : { ...one, at: t - 20, round: t - times.round },
    );
    expect(found(diagnose(seen({ now: t + 25, tests })))).toEqual([]);
    const both = table([1, 2, 3], [e1, e2], () => true);
    expect(found(diagnose(seen({ now: t + 25, tests: both })))).toEqual(['node/node:1', 'node/node:2', 'node/node:3']);
  });

  test('a node that is being tried again through a dead entry is affected too, when nobody waits for it any more', () => {
    const tests = table([1, 2, 3], [e1, e2], (_, __, entry) => entry === e1).map((one) =>
      one.node === 3 && one.entry === e1 ? { ...one, failures: 1, since: t + 25, at: t + 25 } : one,
    );
    expect(found(diagnose(seen({ now: t + times.wait - 1, tests })))).toEqual([]);
    expect(diagnose(seen({ now: t + times.wait, tests })).findings.get(`entry/entry:${e1}`)?.affected).toEqual([
      1, 2, 3,
    ]);
  });

  test('a fault began when the last way was lost, and not when the first one was', () => {
    const tests = table([1, 2, 3], [e1, e2], (_, node, entry) => entry === e1 || node === 2).map((one) =>
      one.entry === e1 ? { ...one, since: t - 9000, failures: 400 } : one,
    );
    expect(diagnose(seen({ tests })).findings.get('node/node:2')?.since).toBe(t);
    const partly = table([1, 2, 3], [e1, e2], (_, __, entry) => entry === e1).map((one) =>
      one.node === 1 && one.entry === e1 ? { ...one, since: t - 9000, failures: 400 } : one,
    );
    expect(diagnose(seen({ tests: partly })).findings.get(`entry/entry:${e1}`)?.since).toBe(t);
  });

  test('a node that works again from one place is not yet broken from the other', () => {
    const tests = [
      ...others,
      cell(inside, 2, mine, { since: t + 15, at: t + 15 }),
      cell(abroad, 2, mine, { failures: 30, since: t - 600, at: t - 20, round: t - times.round, reached: 'nothing' }),
    ];
    const diagnosis = diagnose(seen({ tests }));
    expect(found(diagnosis)).toEqual([]);
    expect(diagnosis.judge({ place: 'node', subject: 'node:2' })).toEqual({
      state: 'gone',
      news: t,
      at: t + 15,
      until: t + 15,
    });
  });

  test('when an entry works again, a node that was not tested through it since then is waited for', () => {
    const again = { failures: 0, since: now - 5, at: now - 5 };
    const before = { failures: 12, since: t - 600, at: t - 15, reached: 'name' } as const;
    const tests = [1, 2, 3].flatMap((node) =>
      [inside, abroad].flatMap((watcher) => [
        cell(watcher, node, e1, node === 3 ? before : again),
        cell(watcher, node, e2, 'works'),
      ]),
    );
    const diagnosis = diagnose(seen({ tests }));
    expect(found(diagnosis)).toEqual([]);
    expect(diagnosis.judge({ place: 'entry', subject: `entry:${e1}` })).toMatchObject({ state: 'gone' });
    // it was tested again, and still fails
    const later = tests.map((test) => ({ ...test, at: test.at + 60 }));
    expect(found(diagnose(seen({ tests: later, now: now + 60 })))).toEqual(['entry/node:3']);
  });

  test('when a watcher gets out again, the nodes that it has not tested since then are waited for', () => {
    const before = { failures: 12, since: t - 600, at: t - 15, reached: 'nothing' } as const;
    const again = { failures: 0, since: now - 5, at: now - 5 };
    const tests = direct([1, 2, 3], () => false).map((test) =>
      test.watcher === inside ? { ...test, ...(test.node === 1 ? again : before) } : test,
    );
    expect(found(diagnose(seen({ tests })))).toEqual([]);
  });

  test('a result older than three minutes says nothing', () => {
    const old = (ago: number) => direct([1, 2, 3], (_, node) => node === 2).map((one) => ({ ...one, at: now - ago }));
    expect(found(diagnose(seen({ tests: old(179).map((one) => ({ ...one, since: t - 600 })) })))).toEqual([
      'node/node:2',
    ]);
    const diagnosis = diagnose(seen({ tests: old(180).map((one) => ({ ...one, since: t - 600 })) }));
    expect(found(diagnosis)).toEqual([]);
    expect(diagnosis.judge({ place: 'node', subject: 'node:2' }).state).toBe('unknown');
  });
});

describe('silence', () => {
  const quiet = (...silent: number[]): Seen['watchers'] =>
    [inside, abroad].map((id) => watcherOf(id, { heardAt: silent.includes(id) ? now - 180 : now }));

  test('a watcher that was not heard for three minutes is a fault, and what it said last counts no more', () => {
    const tests = direct([1, 2, 3], (watcher, node) => watcher === abroad && node === 2);
    const diagnosis = diagnose(seen({ tests, watchers: quiet(abroad) }));
    expect(found(diagnosis)).toEqual([`watcher/watcher:${abroad}`]);
    expect(diagnosis.findings.get(`watcher/watcher:${abroad}`)).toMatchObject({
      since: now - 180,
      detail: { trouble: 'silent' },
    });
    const almost = quiet().map((one) => ({ ...one, heardAt: now - 179 }));
    expect(found(diagnose(seen({ tests: direct([1, 2, 3], () => false), watchers: almost })))).toEqual([]);
  });

  test('when all are silent nothing is known of the nodes: they are neither broken nor fine', () => {
    const tests = direct([1, 2, 3], (_, node) => node === 2);
    const diagnosis = diagnose(seen({ tests, watchers: quiet(inside, abroad) }));
    expect(found(diagnosis)).toEqual([`watcher/watcher:${inside}`, `watcher/watcher:${abroad}`]);
    for (const subject of ['node:1', 'node:2'] as const) {
      expect(diagnosis.judge({ place: 'node', subject }).state).toBe('unknown');
    }
  });

  test('a watcher that was never heard is still being set up', () => {
    const watchers = [watcherOf(inside, { heardAt: 0, awakeSince: 0 })];
    expect(found(diagnose(seen({ tests: [], watchers })))).toEqual([]);
  });

  test('silence counts from the moment since which the worker has listened', () => {
    const listening = { since: now - 179, nodesSince: now - 179 };
    const nodes = [1, 2, 3].map((id) => ({ id, visible: true, lastCheckIn: now - 400, carriers: [] }));
    const quietAll = {
      tests: [],
      nodes,
      watchers: quiet(inside, abroad).map((one) => ({ ...one, heardAt: now - 400 })),
    };
    expect(found(diagnose(seen({ ...quietAll, listening })))).toEqual([]);
  });
});

describe('a watcher that speaks and tests nothing', () => {
  const judged = (diagnosis: Diagnosis) => diagnosis.judge({ place: 'watcher', subject: `watcher:${inside}` });
  const [mine, others] = [inside, abroad].map((id) =>
    direct([1, 2, 3], () => false).filter(({ watcher }) => watcher === id),
  );
  const lastTested = (ago: number) => (mine ?? []).map((test) => ({ ...test, at: now - ago }));
  const tests = (ago: number) => [...lastTested(ago), ...(others ?? [])];
  const allDay = { awakeSince: t - 86_400 };
  const watchers = [watcherOf(inside, allDay), watcherOf(abroad, allDay)];

  test('is a fault after three minutes, counted from its last result', () => {
    expect(found(diagnose(seen({ tests: tests(179), watchers })))).toEqual([]);
    expect(diagnose(seen({ tests: tests(179), watchers })).isSettling).toBe(true);
    const diagnosis = diagnose(seen({ tests: tests(180), watchers }));
    expect(found(diagnosis)).toEqual([`watcher/watcher:${inside}`]);
    expect(judged(diagnosis)).toMatchObject({ finding: { since: now - 180, detail: { trouble: 'idle' } } });
  });

  test('or from when it began to speak, was switched on, or could be heard again', () => {
    const only = (more: Partial<Seen['watchers'][number]>, listening = { since: 0, nodesSince: 0 }) =>
      found(
        diagnose(
          seen({
            tests: others ?? [],
            watchers: [watcherOf(inside, { ...allDay, ...more }), watcherOf(abroad)],
            listening,
          }),
        ),
      );
    expect(only({ awakeSince: now - 179 })).toEqual([]);
    expect(only({ awakeSince: now - 180 })).toEqual([`watcher/watcher:${inside}`]);
    expect(only({ onSince: now - 179 })).toEqual([]);
    expect(only({}, { since: now - 179, nodesSince: 0 })).toEqual([]);
  });

  test('is no fault while there is no node that it could test', () => {
    const nodes = [
      { id: 1, visible: false, lastCheckIn: now, carriers: [] },
      { id: 2, visible: true, lastCheckIn: 0, carriers: [] },
      { id: 3, visible: true, lastCheckIn: now - 200, carriers: [] },
    ];
    expect(found(diagnose(seen({ tests: [], nodes, watchers })))).toEqual(['panel/node:3']);
  });

  test('is over when a connection works, and not because it speaks', () => {
    const fresh = { ...watcherOf(inside), awakeSince: now - 20 };
    const speaks = diagnose(seen({ tests: others ?? [], watchers: [fresh, watcherOf(abroad)] }));
    expect(judged(speaks).state).toBe('waiting');
    expect(judged(diagnose(seen({ tests: tests(5) })))).toMatchObject({ state: 'gone', news: t, at: t - 86_400 });
    // nobody could be heard for a while, and it has not spoken since long before that
    const silent = watcherOf(inside, { heardAt: now - 4000, awakeSince: 0 });
    const listening = { since: now - 30, nodesSince: now - 30 };
    const diagnosis = diagnose(seen({ tests: [], watchers: [silent, watcherOf(abroad)], listening }));
    expect(judged(diagnosis).state).toBe('waiting');
  });

  test('what it said last is no fault of a node, when everything had failed from there', () => {
    const before = { failures: 9, since: now - 900, at: now - 170, reached: 'nothing' } as const;
    const last = (mine ?? []).slice(0, 1).map((test) => ({ ...test, ...before }));
    const open = [{ place: 'watcher', subject: `watcher:${inside}` }] as const;
    const left = [...last, ...(others ?? [])];
    expect(found(diagnose(seen({ tests: left, open })))).toEqual([`watcher/watcher:${inside}`]);
  });
});

describe('watchers that are switched off', () => {
  const [inChina, elsewhere] = [
    { inChina: true, since: t - 500 },
    { inChina: false, since: t - 90 },
  ];
  const open = { place: 'watcher', subject: 'watchers:china' } as const;

  test('the last one in China, or the last one at all', () => {
    const china = diagnose(seen({ tests: [], watchers: [watcherOf(abroad, { awakeSince: now })], off: [inChina] }));
    expect(china.findings.get('watcher/watchers:china')).toMatchObject({ since: t - 500 });
    const all = diagnose(seen({ tests: [], watchers: [], off: [inChina, elsewhere] }));
    expect(found(all)).toEqual(['watcher/watchers:all']);
    expect(all.findings.get('watcher/watchers:all')).toMatchObject({ since: t - 90 });
    expect(all.judge(open)).toEqual({ state: 'taken_in', by: 'watcher/watchers:all' });
    // one that is still being set up does not watch yet
    const setUp = watcherOf(abroad, { heardAt: 0, awakeSince: 0 });
    expect(found(diagnose(seen({ tests: [], watchers: [setUp], off: [inChina] })))).toEqual(['watcher/watchers:all']);
  });

  test('is over when one is switched on again, and dropped when there are none any more', () => {
    const tests = direct([1, 2, 3], () => false);
    const on = diagnose(seen({ tests, off: [inChina, elsewhere] }));
    expect(found(on)).toEqual([]);
    expect(on.judge(open).state).toBe('gone');
    expect(diagnose(seen({ tests: [], watchers: [] })).judge(open)).toEqual({ state: 'dropped', reason: 'deleted' });
  });

  test('one that is switched on again has three minutes to speak', () => {
    const back = (onSince: number) =>
      found(
        diagnose(seen({ tests: [], watchers: [watcherOf(inside, { heardAt: t - 9000, onSince, awakeSince: 0 })] })),
      );
    expect(back(now - 179)).toEqual([]);
    expect(back(now - 180)).toEqual([`watcher/watcher:${inside}`]);
  });
});

describe('a node that fails from one place again and again, and never long enough to compare', () => {
  // it worked from China before it failed from elsewhere, as in every round so far
  const mine = '192.0.2.102';
  const tests = [
    ...direct([1, 3], () => false),
    cell(abroad, 2, mine, 'fails'),
    cell(inside, 2, mine, { at: t - 1, round: t - times.round }),
  ];

  test('is waited for during one round altogether, and then what the others said last counts', () => {
    const after = (seconds: number) => diagnose(seen({ tests, held: new Map([[2, seconds]]) }));
    expect(found(after(times.round - 1))).toEqual([]);
    expect(after(times.round - 1).held).toEqual([2]);
    expect(found(after(times.round))).toEqual(['watcher/node:2']);
    expect(after(times.round).held).toEqual([]);
  });
});

describe('check-ins', () => {
  const checkedIn = (...ago: readonly number[]): Seen['nodes'] =>
    ago.map((seconds, index) => ({ id: index + 1, visible: true, lastCheckIn: now - seconds, carriers: [] }));

  test('a node works and has not checked in for three minutes: it does not reach the panel', () => {
    const diagnosis = diagnose(seen({ nodes: checkedIn(10, 180, 20), tests: direct([1, 2, 3], () => false) }));
    expect(found(diagnosis)).toEqual(['panel/node:2']);
    expect(diagnosis.findings.get('panel/node:2')).toMatchObject({ since: now - 180, detail: { works: true } });
    expect(found(diagnose(seen({ nodes: checkedIn(10, 179, 20), tests: [] })))).toEqual([]);
  });

  test('without a watcher it is not known whether the node works, and it is a fault all the same', () => {
    const diagnosis = diagnose(seen({ nodes: checkedIn(10, 180, 20), tests: [], watchers: [] }));
    expect(found(diagnosis)).toEqual(['panel/node:2']);
    expect(diagnosis.findings.get('panel/node:2')?.detail).not.toHaveProperty('works');
  });

  test('a node that is dead and does not check in is one fault', () => {
    const tests = direct([1, 2, 3], (_, node) => node === 2);
    expect(found(diagnose(seen({ nodes: checkedIn(10, 180, 20), tests })))).toEqual(['node/node:2']);
  });

  test('a fault that is open explains the silence too, when nobody tests the node any more', () => {
    const open = [{ place: 'node', subject: 'node:2' }] as const;
    const silent = { nodes: checkedIn(10, 180, 20), tests: [], watchers: [], open };
    expect(found(diagnose(seen(silent)))).toEqual([]);
  });

  test('nobody checks in any more: the panel, in one fault, and the nodes are waited for until then', () => {
    // each of them checks in once a minute, so the first one is late a minute before the last
    const nodes = (since: number) => checkedIn(since + 59, since + 30, since);
    expect(found(diagnose(seen({ nodes: nodes(125), tests: [] })))).toEqual([]);
    const diagnosis = diagnose(seen({ nodes: nodes(180), tests: [] }));
    expect(found(diagnosis)).toEqual(['panel/panel']);
    expect(diagnosis.findings.get('panel/panel')).toMatchObject({ affected: [1, 2, 3], since: now - 180 });
  });

  test('a node that was silent long before the others is a fault of its own', () => {
    const diagnosis = diagnose(seen({ nodes: checkedIn(7200, 200, 190), tests: [] }));
    expect(found(diagnosis)).toEqual(['panel/node:1', 'panel/panel']);
    expect(diagnosis.findings.get('panel/panel')?.affected).toEqual([2, 3]);
  });

  test('watchers that fall silent together with all nodes are explained by the panel', () => {
    const watchers = [watcherOf(inside, { heardAt: now - 200 })];
    expect(found(diagnose(seen({ nodes: checkedIn(200, 185, 190), tests: [], watchers })))).toEqual(['panel/panel']);
    expect(found(diagnose(seen({ nodes: checkedIn(150, 130, 125), tests: [], watchers })))).toEqual([]);
  });

  test('a check-in that is stamped ahead of the clock counts from the moment since which the worker listens', () => {
    const nodes = checkedIn(10, -3600, 20);
    const since = (ago: number) => ({ since: now - ago, nodesSince: now - ago });
    expect(found(diagnose(seen({ nodes, tests: [], listening: since(179) })))).toEqual([]);
    expect(found(diagnose(seen({ nodes, tests: [], listening: since(180) })))).toEqual(['panel/node:2']);
  });
});

describe('whether more is to come', () => {
  const isSettling = (more: Partial<Seen> & Pick<Seen, 'tests'>): boolean => diagnose(seen(more)).isSettling;

  test('nothing when everything works, or has failed for certain', () => {
    expect(isSettling({ tests: direct([1, 2, 3], () => false) })).toBe(false);
    expect(isSettling({ tests: direct([1, 2, 3], (_, node) => node === 2) })).toBe(false);
  });

  test('a connection that failed once or twice and is being tried again', () => {
    const tests = direct([1, 2, 3], (_, node) => node === 2).map((test) =>
      test.node === 3 && test.watcher === inside
        ? { ...test, failures: 2, since: now - 8, at: now - 3, reached: 'name' as const }
        : test,
    );
    expect(isSettling({ tests })).toBe(true);
  });

  test('a node that fails from one place and was not tested from the other since then', () => {
    const tests = direct([1, 2, 3], (watcher, node) => node === 2 && watcher === inside).map((test) =>
      test.watcher === abroad ? { ...test, at: t - 30 } : test,
    );
    expect(isSettling({ tests })).toBe(true);
  });

  test('a watcher or a node that should have spoken by now', () => {
    const tests = direct([1, 2, 3], () => false);
    const watchers = (heardAt: number) => [watcherOf(inside), watcherOf(abroad, { heardAt })];
    const nodes = (lastCheckIn: number) => [
      { id: 1, visible: true, lastCheckIn: now, carriers: [] },
      { id: 2, visible: true, lastCheckIn, carriers: [] },
    ];
    expect(isSettling({ tests, watchers: watchers(now - 170) })).toBe(true);
    expect(isSettling({ tests, watchers: watchers(now - 80) })).toBe(false);
    expect(isSettling({ tests, watchers: watchers(0) })).toBe(false);
    expect(isSettling({ tests, nodes: nodes(now - 170) })).toBe(true);
    expect(isSettling({ tests, nodes: nodes(now - 80) })).toBe(false);
  });
});

describe('what has no faults', () => {
  const hidden = (more: object): Seen['nodes'] =>
    [1, 2, 3].map((id) => ({ id, visible: true, lastCheckIn: now, carriers: [], ...(id === 2 && more) }));

  test('a hidden node, and one that never checked in', () => {
    const tests = direct([1, 2, 3], (_, node) => node === 2);
    expect(found(diagnose(seen({ tests, nodes: hidden({ visible: false, lastCheckIn: now - 900 }) })))).toEqual([]);
    expect(found(diagnose(seen({ tests, nodes: hidden({ lastCheckIn: 0 }) })))).toEqual([]);
  });

  test('they say nothing about an entry either', () => {
    const tests = [...table([2], [e1], () => true), ...table([1, 3], [e1, e2], () => false)];
    expect(found(diagnose(seen({ tests, nodes: hidden({ visible: false }) })))).toEqual([]);
  });
});

describe('what has become of a fault that is open', () => {
  const working = direct([1, 2, 3], () => false);

  test('it is there, or gone, with the round that says so', () => {
    const broken = diagnose(seen({ tests: direct([1, 2, 3], (_, node) => node === 2) }));
    expect(broken.judge({ place: 'node', subject: 'node:2' })).toMatchObject({ state: 'present' });
    expect(diagnose(seen({ tests: working })).judge({ place: 'node', subject: 'node:2' })).toMatchObject({
      state: 'gone',
      news: t,
    });
  });

  test('a fault of a node that was hidden or deleted is dropped, and says which', () => {
    const nodes = [{ id: 1, visible: false, lastCheckIn: now, carriers: [] }];
    const diagnosis = diagnose(seen({ tests: [], nodes }));
    expect(diagnosis.judge({ place: 'node', subject: 'node:1' })).toEqual({ state: 'dropped', reason: 'hidden' });
    expect(diagnosis.judge({ place: 'panel', subject: 'node:2' })).toEqual({ state: 'dropped', reason: 'deleted' });
    expect(diagnosis.judge({ place: 'watcher', subject: 'watcher:9' })).toEqual({
      state: 'dropped',
      reason: 'deleted',
    });
  });

  test('a fault of a node is taken in by the one of its entry, and by another place of the same node', () => {
    const entry = diagnose(seen({ tests: [...table([1, 2], [e1], () => true), ...direct([3], () => false)] }));
    expect(entry.judge({ place: 'node', subject: 'node:2' })).toEqual({ state: 'taken_in', by: `entry/entry:${e1}` });
    const china = diagnose(seen({ tests: direct([1, 2, 3], (watcher, node) => node === 2 && watcher === inside) }));
    expect(china.judge({ place: 'node', subject: 'node:2' })).toEqual({ state: 'taken_in', by: 'china/node:2' });
    const dead = diagnose(seen({ tests: direct([1, 2, 3], (_, node) => node === 2) }));
    expect(dead.judge({ place: 'panel', subject: 'node:2' })).toEqual({ state: 'taken_in', by: 'node/node:2' });
  });

  test('a node that works again is over although one of its entries is dead', () => {
    const diagnosis = diagnose(seen({ tests: table([1, 2, 3], [e1, e2], (_, __, entry) => entry === e1) }));
    expect(diagnosis.judge({ place: 'node', subject: 'node:2' }).state).toBe('gone');
  });

  test('an entry is over when a node gets through it, and dropped when nobody tests it any more', () => {
    const judge = (diagnosis: Diagnosis) => diagnosis.judge({ place: 'entry', subject: `entry:${e1}` });
    expect(judge(diagnose(seen({ tests: table([1, 2], [e1, e2], () => false) }))).state).toBe('gone');
    const old = (ago: number) =>
      table([1, 2], [e1, e2], () => false).map((one) =>
        one.entry === e1 ? { ...one, failures: 9, at: now - ago } : one,
      );
    expect(judge(diagnose(seen({ tests: old(599) }))).state).toBe('unknown');
    expect(judge(diagnose(seen({ tests: old(600) })))).toEqual({ state: 'dropped', reason: 'not_tested' });
    // nobody tests anything: that says nothing about the entry
    expect(judge(diagnose(seen({ tests: [], watchers: [] }))).state).toBe('unknown');
  });

  test('a node is over from China only when a watcher in China says so', () => {
    const judge = (tests: readonly Tested[]) => diagnose(seen({ tests })).judge({ place: 'china', subject: 'node:2' });
    expect(judge(working).state).toBe('gone');
    const old = { at: now - 200, since: now - 200 };
    expect(judge(working.map((one) => (one.watcher === inside ? { ...one, ...old } : one))).state).toBe('unseen');
  });

  describe('from China, and the one that saw it', () => {
    const third = 3;
    const china = { place: 'china', subject: 'node:2', detail: { watchers: [inside] } } as const;
    const entry = { place: 'china', subject: `entry:${e1}`, detail: { watchers: [inside] } } as const;
    /** The third watcher is in China too, and gets through everywhere. The first one said something so long ago. */
    const after = (seconds: number, more: Partial<Seen> = {}): Diagnosis => {
      const tests = table([1, 2, 3], [e1], () => false).flatMap((test) =>
        test.watcher === inside
          ? [{ ...test, at: now - seconds, since: now - seconds, failures: 3, reached: 'name' as const }]
          : [test, { ...test, watcher: third }],
      );
      const watchers = [
        watcherOf(inside, { heardAt: now - seconds }),
        watcherOf(abroad),
        watcherOf(third, { inChina: true }),
      ];
      return diagnose(seen({ tests, watchers, ...more }));
    };

    const both = [
      ['a node', china],
      ['an entry', entry],
    ] as const;
    test.each(both)('is silent: nobody knows, and after an hour nobody watches it: %s', (_, open) => {
      expect(after(180).judge(open)).toEqual({ state: 'unseen' });
      expect(after(3599).judge(open)).toEqual({ state: 'unseen' });
      expect(after(3600).judge(open)).toEqual({ state: 'dropped', reason: 'not_watched' });
      // the worker was away, and could not hear it either
      const listening = { since: now - 60, nodesSince: now - 60 };
      expect(after(3600, { listening }).judge(open)).toEqual({ state: 'unseen' });
    });

    test.each(both)('is switched off or deleted: nobody watches it, at once: %s', (_, open) => {
      const watchers = [watcherOf(abroad), watcherOf(third, { inChina: true })];
      expect(after(20, { watchers }).judge(open)).toEqual({ state: 'dropped', reason: 'not_watched' });
    });

    test('was switched on again a while ago: it has an hour to test', () => {
      const on = (seconds: number) => [
        watcherOf(inside, { heardAt: now - 9000, onSince: now - seconds }),
        watcherOf(abroad),
      ];
      expect(after(9000, { watchers: on(3599) }).judge(china)).toEqual({ state: 'unseen' });
      expect(after(9000, { watchers: on(3600) }).judge(china)).toEqual({ state: 'dropped', reason: 'not_watched' });
    });

    test('tests other nodes, and nobody tests this entry any more: no node uses it', () => {
      const tests = [
        ...direct([1, 2, 3], () => false),
        ...table([1], [e1], () => true).map((one) => ({ ...one, at: now - 600 })),
      ];
      expect(diagnose(seen({ tests })).judge(entry)).toEqual({ state: 'dropped', reason: 'not_tested' });
    });

    test('is not forgotten either when it fails from somewhere else meanwhile', () => {
      const tests = [
        ...direct([1, 2, 3], (watcher, node) => watcher === abroad && node === 2),
        ...direct([1, 2, 3], () => false).map((one) => ({ ...one, watcher: third })),
      ].map((one) => (one.watcher === inside ? { ...one, at: now - 900, since: now - 900 } : one));
      const watchers = [watcherOf(inside, { heardAt: now - 900 }), watcherOf(abroad), watcherOf(third)];
      const diagnosis = diagnose(seen({ tests, watchers, open: [china] }));
      expect(diagnosis.judge(china)).toEqual({ state: 'taken_in', by: 'watcher/node:2' });
      // so the one that takes it in is not over before the first one is back
      expect(diagnosis.findings.get('watcher/node:2')?.detail.watchers).toEqual([inside, abroad]);
    });

    test('is not forgotten while it is silent and another one fails too', () => {
      const tests = direct([1, 2, 3], (watcher, node) => watcher === inside && node === 2);
      const watchers = [watcherOf(inside), watcherOf(abroad), watcherOf(third, { inChina: true, heardAt: now - 900 })];
      const old = direct([2], () => true).map((one) => ({ ...one, watcher: third, at: now - 900 }));
      const open = { ...china, detail: { watchers: [inside, third] } };
      const judged = diagnose(seen({ tests: [...tests, ...old], watchers, open: [open] })).judge(open);
      expect(judged).toMatchObject({ state: 'present', finding: { detail: { watchers: [inside, third] } } });
    });
  });

  test('a way through an entry is over only when that way was tested', () => {
    const open = { place: 'entry', subject: 'node:2', detail: { entries: [e1] } } as const;
    const all = table([1, 2, 3], [e1, e2], () => false);
    expect(diagnose(seen({ tests: all })).judge(open).state).toBe('gone');
    const without = all.map((one) => (one.node === 2 && one.entry === e1 ? { ...one, at: now - 200 } : one));
    expect(diagnose(seen({ tests: without })).judge(open).state).toBe('unseen');
  });

  test('a check-in is news by its time, and an old one is none', () => {
    const nodes = (ago: number) => [{ id: 1, visible: true, lastCheckIn: now - ago, carriers: [] }];
    const judge = (ago: number) =>
      diagnose(seen({ tests: [], nodes: nodes(ago), listening: { since: now - 5, nodesSince: now - 5 } })).judge({
        place: 'panel',
        subject: 'node:1',
      });
    expect(judge(10)).toEqual({ state: 'gone', news: now - 10, at: now - 10, until: now - 10 });
    expect(judge(500).state).toBe('unknown');
  });

  test('a fault that comes and goes is there as long as anything is wrong with the same thing', () => {
    const china = seen({ tests: direct([1, 2, 3], (watcher, node) => node === 2 && watcher === inside) });
    expect(diagnose(china).judge({ place: 'node', subject: 'node:2', unstable: true })).toMatchObject({
      state: 'present',
      finding: { place: 'china' },
    });
  });
});
