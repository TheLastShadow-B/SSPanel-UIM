import type { CarrierState } from '../probes/line-state.ts';
import { steps, type Counted, type Step } from './attempt.ts';
import { changeBegan, compare, isKnown, type Compared } from './compare.ts';
import { lastHeard } from './listening.ts';
import { times } from './times.ts';

/**
 * Where a fault is. `node`: the node itself. `entry`: the address by which nodes are reached, or the way from it to one
 * node. `china`: the way from China. `watcher`: a watcher, or the way from one outside of China to a node. `page`: a page
 * that the watchers fetch. `panel`: a node that does not reach the panel, or the panel, when none does.
 */
export const faultPlaces = ['node', 'entry', 'china', 'watcher', 'page', 'panel'] as const;
export type FaultPlace = (typeof faultPlaces)[number];

/** What a fault is about. Together with the place it names a fault; only one of each can be open. */
export type Subject = `node:${number}` | `entry:${string}` | `watcher:${number}` | `page:${number}` | 'panel';
export type FaultName = `${FaultPlace}/${Subject}`;
export const faultName = ({ place, subject }: { place: FaultPlace; subject: Subject }): FaultName =>
  `${place}/${subject}`;

/** The newest result of one watcher for one node through one entry. */
export interface Tested extends Counted {
  readonly watcher: number;
  readonly node: number;
  /** The address that was tried, or the name when it led to none. */
  readonly entry: string;
  /** Whether each of the two pages came; null when it was not tried. */
  readonly pages: readonly [boolean | null, boolean | null];
}

/** Everything that the rules look at, as it is at one moment. All times are seconds since 1970. */
export interface Seen {
  readonly now: number;
  readonly listening: { readonly since: number; readonly nodesSince: number };
  /** `heardAt`: 0 when it was never heard. */
  readonly watchers: readonly { readonly id: number; readonly inChina: boolean; readonly heardAt: number }[];
  /** `lastCheckIn`: 0 when there was none. `carriers`: how the node reaches each of them, by its measurements. */
  readonly nodes: readonly {
    readonly id: number;
    readonly visible: boolean;
    readonly lastCheckIn: number;
    readonly carriers: readonly CarrierState[];
  }[];
  readonly tests: readonly Tested[];
  /** The faults that are open. They explain things too. */
  readonly open?: readonly Named[];
}

interface Named {
  readonly place: FaultPlace;
  readonly subject: Subject;
}
type WatchedNode = Seen['nodes'][number];

/** More about a fault, for the words of a message and for the page. */
export interface FaultDetail {
  /** The entries through which it fails. */
  readonly entries?: readonly string[];
  /** The watchers from which it fails. */
  readonly watchers?: readonly number[];
  /** How far the best connection got. */
  readonly reached?: Step;
  /** Some get through to the node, or through the entry, all the same. Missing when nobody knows. */
  readonly works?: boolean;
  /** Of a watcher: it says nothing, or else everything fails from it. */
  readonly silent?: boolean;
  /** Of a watcher from which everything fails: there is no other one to compare it with. */
  readonly alone?: boolean;
}

export interface Finding extends Named {
  readonly since: number;
  /** The nodes that it takes away from customers, or cuts off from the panel. */
  readonly affected: readonly number[];
  readonly detail: FaultDetail;
}

/**
 * What has become of a fault that is open. `gone`: it was seen to be good, and `news` tells one such round from the
 * next. `waiting`: nothing to say yet, the watchers are at work. `unknown`: nobody knows. `taken_in`: another one
 * explains it. `dropped`: there is nothing left that could be broken.
 */
export type Judgement =
  | { readonly state: 'present'; readonly finding: Finding }
  | { readonly state: 'gone'; readonly news: number; readonly at: number }
  | { readonly state: 'waiting' | 'unknown' }
  | { readonly state: 'taken_in'; readonly by: FaultName }
  | { readonly state: 'dropped'; readonly reason: 'hidden' | 'deleted' | 'not_tested' };

export interface Diagnosis {
  readonly findings: ReadonlyMap<FaultName, Finding>;
  /** Something else may be found very soon: it has failed, and it is not certain yet. */
  readonly isSettling: boolean;
  judge(open: Named & { readonly unstable?: boolean; readonly detail?: FaultDetail }): Judgement;
}

function groupBy<K, T>(items: readonly T[], key: (item: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  for (const item of items) {
    const group = groups.get(key(item));
    if (group) group.push(item);
    else groups.set(key(item), [item]);
  }
  return groups;
}
const distinct = <T>(items: readonly T[]): T[] => [...new Set(items)];
const numbers = (items: readonly number[]): number[] => distinct(items).sort((a, b) => a - b);
const furthest = (tests: readonly Tested[]): Step =>
  steps[Math.max(...tests.map(({ reached }) => steps.indexOf(reached)))] ?? 'nothing';
const detailOf = (tests: readonly Tested[]): FaultDetail => ({
  entries: distinct(tests.map(({ entry }) => entry)).sort(),
  watchers: numbers(tests.map(({ watcher }) => watcher)),
  reached: furthest(tests),
});
/** A connection that works, as news: the round that said so last, and since when it has been so. */
const goodNews = (works: readonly Tested[]): Judgement => ({
  state: 'gone',
  news: Math.max(...works.map(({ round }) => round)),
  at: Math.max(...works.map(({ since }) => since)),
});

/** What the watchers say about one node, or about one entry. */
interface View {
  readonly all: Compared;
  /** Only from China. */
  readonly inside: Compared;
}
/** What is wrong with the connections to a node, if anything. */
interface NodeView extends View {
  /** Something about it is not decided yet. */
  readonly isHeld: boolean;
  /** The faults that account for it when nobody gets through. */
  readonly explainedBy: FaultName | undefined;
}

/** Looks at everything once. What is not known is never a fault of a node, and never fine either. */
class Round {
  readonly findings = new Map<FaultName, Finding>();
  isSettling = false;
  readonly #seen: Seen;
  readonly #nodes: ReadonlyMap<number, WatchedNode>;
  readonly #inChina: ReadonlySet<number>;
  /** Watchers about which it is not decided yet whether everything fails from there. */
  readonly #doubtful = new Set<number>();
  readonly #entries = new Map<string, View>();
  /** Entries through which nobody gets, and about which it is not decided yet whether it is they. */
  readonly #undecided = new Set<FaultName>();
  readonly #views = new Map<number, NodeView>();
  #tests: readonly Tested[];
  #ofWatchers: ReadonlyMap<number, Compared> = new Map();
  /** When the first connection worked, of those that work now: from a watcher, and from it through an entry. */
  readonly #firstSuccess = new Map<string, number>();

  constructor(seen: Seen) {
    this.#seen = seen;
    this.#nodes = new Map(seen.nodes.map((node) => [node.id, node]));
    this.#inChina = new Set(seen.watchers.flatMap(({ id, inChina }) => (inChina ? [id] : [])));
    const heard = new Set(
      seen.watchers.flatMap((one) => (one.heardAt > 0 && !this.#isSilent(one.heardAt) ? [one.id] : [])),
    );
    this.#tests = seen.tests.filter(
      (test) => heard.has(test.watcher) && this.#hasFaults(test.node) && isKnown(test, seen.now),
    );
    for (const { watcher, entry, failures, since } of this.#tests) {
      if (failures > 0) continue;
      for (const way of [`${watcher}`, `${watcher} ${entry}`]) {
        this.#firstSuccess.set(way, Math.min(since, this.#firstSuccess.get(way) ?? since));
      }
    }
    this.#lookAtCheckInsOfAll();
    this.#lookAtWatchers();
    this.#lookAtPages();
    this.#lookAtEntries();
    for (const [node, tests] of groupBy(this.#tests, (test) => test.node)) this.#lookAtNode(node, tests);
    for (const node of seen.nodes) this.#lookAtCheckIn(node);
    this.isSettling = this.#isMoreToCome();
  }

  #isMoreToCome(): boolean {
    const { now, watchers, nodes, listening } = this.#seen;
    const isLate = (at: number): boolean => {
      const silent = now - lastHeard(at, listening.since, now);
      return at > 0 && silent >= times.quiet && silent < times.silence;
    };
    return (
      this.#doubtful.size > 0 ||
      this.#undecided.size > 0 ||
      [...this.#views.values()].some(({ isHeld, all }) => isHeld || all.isWaiting) ||
      watchers.some(({ heardAt }) => isLate(heardAt)) ||
      nodes.some(({ id, lastCheckIn }) => this.#hasFaults(id) && isLate(lastCheckIn))
    );
  }

  #add(place: FaultPlace, subject: Subject, rest: Omit<Finding, 'place' | 'subject'>): FaultName {
    const name = faultName({ place, subject });
    this.findings.set(name, { place, subject, ...rest });
    return name;
  }

  /** A hidden node is there for nobody, and one that never checked in is still being set up. */
  #hasFaults(node: number): boolean {
    const found = this.#nodes.get(node);
    return found !== undefined && found.visible && found.lastCheckIn > 0;
  }

  #isSilent(heardAt: number, since = this.#seen.listening.since): boolean {
    return this.#seen.now - lastHeard(heardAt, since, this.#seen.now) >= times.silence;
  }

  /** The nodes that stopped checking in together, when nobody checks in any more. Then it is not for them to explain. */
  #silentTogether: readonly number[] = [];
  #lookAtCheckInsOfAll(): void {
    const { now, listening } = this.#seen;
    const nodes = this.#seen.nodes.filter(({ id }) => this.#hasFaults(id));
    const since = (node: WatchedNode): number => lastHeard(node.lastCheckIn, 0, now);
    const newest = Math.max(0, ...nodes.map(since));
    if (now - Math.max(newest, listening.since) < times.quiet) return;
    const together = nodes.filter((node) => since(node) >= newest - times.together).map(({ id }) => id);
    if (together.length < 2) return;
    this.#silentTogether = together;
    // those that are dead themselves are taken out when that is known
    if (this.#isSilent(newest)) this.#add('panel', 'panel', { since: newest, affected: together, detail: {} });
  }

  #lookAtWatchers(): void {
    for (const { id, heardAt } of this.#seen.watchers) {
      if (heardAt === 0 || !this.#isSilent(heardAt)) continue;
      // nobody reaches the panel, so neither does a watcher
      if (this.#silentTogether.length > 0) continue;
      this.#add('watcher', `watcher:${id}`, { since: heardAt, affected: [], detail: { silent: true } });
    }

    const ofWatchers = new Map(
      [...groupBy(this.#tests, ({ watcher }) => watcher)].map(([id, tests]) => [id, compare(tests, this.#seen.now)]),
    );
    this.#ofWatchers = ofWatchers;
    const failing = [...ofWatchers].filter(
      ([, { works, fails }]) => works.length === 0 && distinct(fails.map(({ node }) => node)).length >= 2,
    );
    const [only] = failing;
    // from several places it is not a matter of the place
    if (failing.length !== 1 || !only) return;
    const [id, { fails, isWaiting }] = only;
    const others = [...ofWatchers.values()].filter((one) => one !== only[1]);
    const alone = others.length === 0;
    if (isWaiting || (!alone && others.every(({ works }) => works.length === 0))) {
      this.#doubtful.add(id);
      return;
    }
    const detail = { ...detailOf(fails), entries: [], silent: false, alone };
    this.#add('watcher', `watcher:${id}`, { since: changeBegan(fails), affected: [], detail });
    this.#tests = this.#tests.filter(({ watcher }) => watcher !== id);
  }

  #lookAtPages(): void {
    const works = this.#tests.filter(({ failures }) => failures === 0);
    for (const [index, other] of [
      [0, 1],
      [1, 0],
    ] as const) {
      const tried = works.filter(({ pages }) => pages[index] !== null);
      if (new Set(tried.map(({ node }) => node)).size < 2) continue;
      if (!tried.every(({ pages }) => pages[index] === false && pages[other] === true)) continue;
      this.#add('page', `page:${index + 1}`, {
        since: Math.max(...tried.map(({ at }) => at)),
        affected: [],
        detail: {},
      });
    }
  }

  #lookAtEntries(): void {
    const ofNodes = groupBy(this.#tests, ({ node }) => node);
    for (const [entry, tests] of groupBy(this.#tests, (test) => test.entry)) {
      const view = this.#view(tests);
      this.#entries.set(entry, view);
      const inside = tests.filter(({ watcher }) => this.#inChina.has(watcher));
      if (view.all.works.length === 0) this.#lookAtEntry('entry', entry, tests, view.all, ofNodes);
      else this.#lookAtEntry('china', entry, inside, view.inside, ofNodes);
    }
  }

  #view(tests: readonly Tested[]): View {
    const { now } = this.#seen;
    return {
      all: compare(tests, now),
      inside: compare(
        tests.filter(({ watcher }) => this.#inChina.has(watcher)),
        now,
      ),
    };
  }

  /**
   * Nobody gets through an entry, be it from anywhere or from China. It is the entry when a node that fails there works
   * through another one, or when several nodes have no other. Otherwise nothing tells a dead entry from dead nodes.
   */
  #lookAtEntry(
    place: 'entry' | 'china',
    entry: string,
    tests: readonly Tested[],
    { works, fails, isWaiting }: Compared,
    ofNodes: ReadonlyMap<number, readonly Tested[]>,
  ): void {
    if (works.length > 0 || fails.length === 0) return;
    const nodes = distinct(fails.map(({ node }) => node)).map((node) =>
      (ofNodes.get(node) ?? []).filter(({ watcher }) => place === 'entry' || this.#inChina.has(watcher)),
    );
    const ways = nodes.map((own) => compare(own, this.#seen.now));
    const hasOther = ways.some((way) => way.works.length > 0);
    const areAlone = nodes.length >= 2 && nodes.every((own) => own.every((test) => test.entry === entry));
    if (isWaiting || this.#isDoubtful(fails) || (!hasOther && !areAlone && ways.some((way) => way.isWaiting))) {
      this.#undecided.add(`${place}/entry:${entry}`);
    } else if (hasOther || areAlone) {
      const affected = numbers(tests.map(({ node }) => node));
      this.#add(place, `entry:${entry}`, { since: changeBegan(fails), affected, detail: detailOf(fails) });
    }
  }

  /** From which watchers it fails is not decided yet. */
  #isDoubtful = (tests: readonly Tested[]): boolean => tests.some(({ watcher }) => this.#doubtful.has(watcher));

  /** The fault of an entry that accounts for a connection that failed. */
  #entryOf(test: Tested): FaultName | undefined {
    const dead: FaultName = `entry/entry:${test.entry}`;
    if (this.findings.has(dead)) return dead;
    const fromChina: FaultName = `china/entry:${test.entry}`;
    return this.#inChina.has(test.watcher) && this.findings.has(fromChina) ? fromChina : undefined;
  }

  /** Whether its entry may still turn out to be dead. */
  #mayBeDead = ({ entry, watcher }: Tested): boolean =>
    this.#undecided.has(`entry/entry:${entry}`) ||
    (this.#inChina.has(watcher) && this.#undecided.has(`china/entry:${entry}`));

  /**
   * Nothing worked from its watcher, or through its entry, when this connection failed, and something does now. Then it
   * is not known yet whether it is the node: the watcher comes round to it again.
   */
  #isOvertaken({ watcher, entry, at }: Tested): boolean {
    return [`${watcher}`, `${watcher} ${entry}`].some((way) => {
      const first = this.#firstSuccess.get(way);
      return first !== undefined && first > at && this.#seen.now - first < times.round;
    });
  }

  #lookAtNode(node: number, tests: readonly Tested[]): void {
    const view = this.#view(tests);
    const { works, fails, isWaiting } = view.all;
    const own = fails.filter((test) => this.#entryOf(test) === undefined);
    const isHeld =
      (isWaiting && (fails.length > 0 || works.length === 0)) ||
      this.#isDoubtful(fails) ||
      own.some((test) => this.#mayBeDead(test) || this.#isOvertaken(test));
    let explainedBy: FaultName | undefined;
    if (fails.length > 0 && !isHeld) {
      if (works.length > 0) {
        if (own.length > 0) this.#addWay(node, own, works);
      } else if (own.length > 0) {
        explainedBy = this.#addDead(node, fails, own);
      } else {
        const [first] = fails;
        explainedBy = first && this.#entryOf(first);
      }
    }
    this.#views.set(node, { ...view, isHeld, explainedBy });
  }

  /** Nobody gets through to a node, and dead entries account for only a part of it. */
  #addDead(node: number, fails: readonly Tested[], own: readonly Tested[]): FaultName {
    const found = this.#nodes.get(node);
    const tested = (found?.carriers ?? []).filter((state) => state !== 'not_tested');
    const isAlive = found !== undefined && !this.#isSilent(found.lastCheckIn);
    const isCutOff = isAlive && tested.length > 0 && tested.every((state) => state === 'down');
    const onlyFromChina = fails.every(({ watcher }) => this.#inChina.has(watcher));
    const place = onlyFromChina && isCutOff ? 'china' : 'node';
    for (const name of fails.map((test) => this.#entryOf(test))) if (name) this.#withoutNode(name, node);
    return this.#add(place, `node:${node}`, { since: changeBegan(own), affected: [node], detail: detailOf(fails) });
  }

  /** Some get through to a node and others do not. The worst of it names the place. */
  #addWay(node: number, own: readonly Tested[], works: readonly Tested[]): void {
    const through = new Set(works.map(({ watcher }) => watcher));
    const shutOut = own.filter(({ watcher }) => !through.has(watcher));
    const fromChina = shutOut.filter(({ watcher }) => this.#inChina.has(watcher));
    const partly = own.filter(({ watcher }) => through.has(watcher));
    const [place, tests] =
      fromChina.length > 0
        ? (['china', fromChina] as const)
        : partly.length > 0
          ? (['entry', partly] as const)
          : (['watcher', shutOut] as const);
    const detail = { ...detailOf(tests), works: true };
    this.#add(place, `node:${node}`, { since: changeBegan(tests), affected: [node], detail });
  }

  #lookAtCheckIn(node: WatchedNode): void {
    const { id, lastCheckIn } = node;
    const { now, listening, open = [] } = this.#seen;
    if (!this.#hasFaults(id)) return;
    const view = this.#views.get(id);
    const works = (view?.all.works.length ?? 0) > 0;
    const isDead =
      view?.explainedBy !== undefined ||
      (!works &&
        open.some(({ place, subject }) => subject === `node:${id}` && (place === 'node' || place === 'china')));
    if (this.#silentTogether.includes(id)) {
      // what is dead is silent for that reason
      if (isDead) this.#withoutNode('panel/panel', id);
      return;
    }
    if (!this.#isSilent(lastCheckIn, listening.nodesSince || listening.since) || isDead) return;
    if (view?.isHeld === true && !works) return;
    const since = lastHeard(lastCheckIn, 0, now) || listening.since;
    this.#add('panel', `node:${id}`, { since, affected: [id], detail: works ? { works } : {} });
  }

  /** Another fault accounts for a node, so this one does not take it away from anybody. */
  #withoutNode(name: FaultName, node: number): void {
    const finding = this.findings.get(name);
    if (!finding) return;
    const affected = finding.affected.filter((id) => id !== node);
    if (affected.length > 0) this.findings.set(name, { ...finding, affected });
    else this.findings.delete(name);
  }

  judge(open: Parameters<Diagnosis['judge']>[0]): Judgement {
    const exact = this.findings.get(faultName(open));
    if (exact) return { state: 'present', finding: exact };
    if (open.unstable === true) {
      const same = [...this.findings.values()].find(({ subject }) => subject === open.subject);
      if (same) return { state: 'present', finding: same };
    }
    const [kind, id = ''] = open.subject.split(/:(.*)/s);
    if (kind === 'node') return this.#judgeNode(open, Number(id));
    if (kind === 'entry') return this.#judgeEntry(open.place, id);
    if (kind === 'watcher') return this.#judgeWatcher(Number(id));
    if (kind === 'page') return this.#judgePage(Number(id) - 1);
    return this.#judgePanel(this.#seen.nodes.filter((node) => this.#hasFaults(node.id)));
  }

  #judgeNode(open: Parameters<Diagnosis['judge']>[0], id: number): Judgement {
    const node = this.#nodes.get(id);
    if (!node) return { state: 'dropped', reason: 'deleted' };
    if (!node.visible) return { state: 'dropped', reason: 'hidden' };
    const view = this.#views.get(id);
    if (open.place === 'panel') {
      if (view?.explainedBy !== undefined) return { state: 'taken_in', by: view.explainedBy };
      if (this.findings.get('panel/panel')?.affected.includes(id) === true)
        return { state: 'taken_in', by: 'panel/panel' };
      return this.#judgePanel([node]);
    }
    if (!view) return { state: 'unknown' };
    if (view.explainedBy !== undefined) return { state: 'taken_in', by: view.explainedBy };
    const moved = (['china', 'entry', 'watcher'] as const)
      .map((place): FaultName => `${place}/node:${id}`)
      .find((name) => this.findings.has(name));
    if (moved !== undefined) return { state: 'taken_in', by: moved };
    const { works, isWaiting } = this.#waysOf(open, view);
    if (works.length > 0) return goodNews(works);
    return { state: isWaiting || view.isHeld ? 'waiting' : 'unknown' };
  }

  /** The connections to a node that a fault of it is about. */
  #waysOf({ place, detail }: Parameters<Diagnosis['judge']>[0], { all, inside }: NodeView): Compared {
    if (place === 'china') return inside;
    const counts = (test: Tested): boolean =>
      place === 'entry'
        ? detail?.entries?.includes(test.entry) !== false
        : place !== 'watcher' || !this.#inChina.has(test.watcher);
    return { ...all, works: all.works.filter(counts), fails: all.fails.filter(counts) };
  }

  #judgeEntry(place: FaultPlace, entry: string): Judgement {
    const moved = (['entry', 'china'] as const)
      .map((other): FaultName => `${other}/entry:${entry}`)
      .find((name) => this.findings.has(name));
    if (moved !== undefined) return { state: 'taken_in', by: moved };
    const view = this.#entries.get(entry);
    if (!view) {
      const last = Math.max(0, ...this.#seen.tests.filter((test) => test.entry === entry).map(({ at }) => at));
      const isForgotten = this.#tests.length > 0 && this.#seen.now - last >= times.forgotten;
      return isForgotten ? { state: 'dropped', reason: 'not_tested' } : { state: 'unknown' };
    }
    const { works, fails, isWaiting } = place === 'china' ? view.inside : view.all;
    if (works.length > 0) return goodNews(works);
    return { state: isWaiting || fails.length > 0 ? 'waiting' : 'unknown' };
  }

  #judgeWatcher(id: number): Judgement {
    const watcher = this.#seen.watchers.find((one) => one.id === id);
    if (!watcher) return { state: 'dropped', reason: 'deleted' };
    if (this.#isSilent(watcher.heardAt)) {
      const all: FaultName = 'panel/panel';
      return this.findings.has(all) ? { state: 'taken_in', by: all } : { state: 'waiting' };
    }
    const own = this.#ofWatchers.get(id);
    // it speaks, and there is nothing that it could test
    if (!own) return { state: 'gone', news: watcher.heardAt, at: watcher.heardAt };
    return own.works.length > 0 ? goodNews(own.works) : { state: 'waiting' };
  }

  #judgePage(index: number): Judgement {
    const came = this.#tests.filter(({ failures, pages }) => failures === 0 && pages[index] !== false);
    return came.length > 0 ? goodNews(came) : { state: 'unknown' };
  }

  /** Whether one of these nodes has checked in again. */
  #judgePanel(nodes: readonly WatchedNode[]): Judgement {
    const { now } = this.#seen;
    const newest = Math.max(0, ...nodes.map(({ lastCheckIn }) => lastHeard(lastCheckIn, 0, now)));
    if (newest === 0 || now - newest >= times.silence) return { state: 'unknown' };
    return { state: 'gone', news: newest, at: newest };
  }
}

/** Says what is broken and where, from what all watchers, the check-ins and the measurements say at one moment. */
export function diagnose(seen: Seen): Diagnosis {
  const round = new Round(seen);
  return { findings: round.findings, isSettling: round.isSettling, judge: (open) => round.judge(open) };
}
