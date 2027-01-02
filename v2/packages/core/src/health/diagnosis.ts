import type { CarrierState } from '../probes/line-state.ts';
import { steps, type Counted, type Step } from './attempt.ts';
import { changeBegan, compare, isKnown, type Compared } from './compare.ts';
import { lastHeard } from './listening.ts';
import { failuresOfAFault, isAhead, times } from './times.ts';

/**
 * Where a fault is. `node`: the node itself. `entry`: the address by which nodes are reached, or the way from it to one
 * node. `china`: the way from China. `watcher`: a watcher, or the way from one outside of China to a node. `page`: a page
 * that the watchers fetch. `panel`: a node that does not reach the panel, or the panel, when none does.
 */
export const faultPlaces = ['node', 'entry', 'china', 'watcher', 'page', 'panel'] as const;
export type FaultPlace = (typeof faultPlaces)[number];
/** Whether a fault of a node is one that only some watchers see, while others get through. */
export const isOfSome = (place: FaultPlace): boolean => place === 'china' || place === 'watcher' || place === 'entry';

/** What a fault is about. Together with the place it names a fault; only one of each can be open. */
export type Subject =
  | `node:${number}`
  | `entry:${string}`
  | `watcher:${number}`
  /** All watchers, or all in China. */
  | 'watchers:all'
  | 'watchers:china'
  | `page:${number}`
  | 'panel';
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
  /** Those that are switched on. */
  readonly watchers: readonly {
    readonly id: number;
    readonly inChina: boolean;
    /** 0 when it was never heard. */
    readonly heardAt: number;
    /** When it was switched on again; 0 when it never was off. */
    readonly onSince: number;
    /** Since when it speaks without falling silent; 0 while it is silent. */
    readonly awakeSince: number;
  }[];
  /** Those that have worked and are switched off, and since when. */
  readonly off: readonly { readonly inChina: boolean; readonly since: number }[];
  /** For how long it could not be decided where a node fails, altogether, while the same trouble lasts. */
  readonly held: ReadonlyMap<number, number>;
  /** `lastCheckIn`: 0 when there was none. `carriers`: how the node reaches each of them, by its measurements. */
  readonly nodes: readonly {
    readonly id: number;
    readonly visible: boolean;
    readonly lastCheckIn: number;
    readonly carriers: readonly CarrierState[];
  }[];
  /** Of the last minutes, and the last ones of whatever an open fault is about that only some watchers saw. */
  readonly tests: readonly Tested[];
  /** The faults that are open. They explain things too. */
  readonly open: readonly Open[];
}

interface Named {
  readonly place: FaultPlace;
  readonly subject: Subject;
}
type WatchedNode = Seen['nodes'][number];
type Watcher = Seen['watchers'][number];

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
  /** Of a watcher: it says nothing, it speaks and tests nothing, or everything fails from there. */
  readonly trouble?: WatcherTrouble;
  /** Of a watcher from which everything fails: there is no other one to compare it with. */
  readonly alone?: boolean;
  /** The same, when it is in China and no other one there can say whether it is the way from China. */
  readonly aloneInChina?: boolean;
}

/** What can be wrong with a watcher. */
export const watcherTroubles = ['silent', 'idle', 'cut_off'] as const;
export type WatcherTrouble = (typeof watcherTroubles)[number];

export interface Finding extends Named {
  readonly since: number;
  /** The nodes that it takes away from customers, or cuts off from the panel. */
  readonly affected: readonly number[];
  readonly detail: FaultDetail;
}

/**
 * What has become of a fault that is open. `gone`: it was seen to be good, since `at` and last at `until`, and `news`
 * tells one such round from the next. `waiting`: nothing to say yet, the watchers are at work. `failing`: it still
 * fails, and where is not decided yet. `unknown`: nobody knows. `unseen`: one of those that saw it says nothing about it
 * for now. `taken_in`: another one explains it. `dropped`: there is nothing left that could be broken, or nobody left
 * who could see it.
 */
export type Judgement =
  | { readonly state: 'present'; readonly finding: Finding }
  | { readonly state: 'gone'; readonly news: number; readonly at: number; readonly until: number }
  | { readonly state: 'waiting' | 'failing' | 'unknown' | 'unseen' }
  | { readonly state: 'taken_in'; readonly by: FaultName }
  | { readonly state: 'dropped'; readonly reason: 'hidden' | 'deleted' | 'not_tested' | 'not_watched' };

export interface Diagnosis {
  readonly findings: ReadonlyMap<FaultName, Finding>;
  /** Something else may be found very soon: it has failed, and it is not certain yet. */
  readonly isSettling: boolean;
  /** The nodes that fail for certain, and about which it is not decided yet where. */
  readonly held: readonly number[];
  judge(open: Open): Judgement;
}
/** A fault that is open, as far as the rules need it. */
type Open = Named & { readonly unstable?: boolean; readonly detail?: FaultDetail };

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
/** A connection that works, as news: the round that said so last, since when it has been so, and when it was seen last. */
const goodNews = (works: readonly Tested[], sinceWhen = ({ since }: Tested): number => since): Judgement => ({
  state: 'gone',
  news: Math.max(...works.map(({ round }) => round)),
  at: Math.max(...works.map(sinceWhen)),
  until: Math.max(...works.map(({ at }) => at)),
});

/** What the watchers say about one node, or about one entry. */
interface View {
  readonly all: Compared;
  /** Only from China. */
  readonly inside: Compared;
}
/** What is wrong with the connections to a node, if anything. */
interface NodeView extends View {
  readonly tests: readonly Tested[];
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
  /** A watcher speaks, and has tested nothing for a while. */
  #isIdleSoon = false;
  /** When the first connection worked, of those that work now: from a watcher, and from it through an entry. */
  readonly #firstSuccess = new Map<string, number>();

  constructor(seen: Seen) {
    this.#seen = seen;
    this.#nodes = new Map(seen.nodes.map((node) => [node.id, node]));
    this.#inChina = new Set(seen.watchers.flatMap(({ id, inChina }) => (inChina ? [id] : [])));
    const heard = new Set(
      seen.watchers.flatMap((one) => (one.heardAt > 0 && !this.#isWatcherSilent(one) ? [one.id] : [])),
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
    for (const open of seen.open) this.#rememberThoseAway(open);
    this.isSettling = this.#isMoreToCome();
  }

  #isMoreToCome(): boolean {
    const { now, watchers, nodes, listening } = this.#seen;
    const isLate = (at: number): boolean => {
      const silent = now - lastHeard(at, listening.since, now);
      return at > 0 && silent >= times.quiet && silent < times.silence;
    };
    return (
      this.#isIdleSoon ||
      this.#doubtful.size > 0 ||
      this.#undecided.size > 0 ||
      [...this.#views.values()].some(({ isHeld, all }) => isHeld || all.isWaiting) ||
      watchers.some(({ heardAt, onSince }) => heardAt > 0 && isLate(Math.max(heardAt, onSince))) ||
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

  #isWatcherSilent({ heardAt, onSince }: Watcher): boolean {
    return this.#isSilent(heardAt, Math.max(this.#seen.listening.since, onSince));
  }

  /** Nobody waits for this node any more: for a whole round it could not be decided where it fails. */
  #isTired = (node: number): boolean => (this.#seen.held.get(node) ?? 0) >= times.round;
  #compare = (tests: readonly Tested[]): Compared => compare(tests, this.#seen.now, this.#isTired);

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
    this.#lookAtThoseThatAreOff();
    for (const watcher of this.#seen.watchers) {
      const { id, heardAt } = watcher;
      if (heardAt === 0) continue;
      if (!this.#isWatcherSilent(watcher)) this.#lookAtWorkOf(watcher);
      // nobody reaches the panel, so neither does a watcher
      else if (this.#silentTogether.length === 0) {
        this.#add('watcher', `watcher:${id}`, { since: heardAt, affected: [], detail: { trouble: 'silent' } });
      }
    }

    const ofWatchers = new Map(
      [...groupBy(this.#tests, ({ watcher }) => watcher)].map(([id, tests]) => [id, this.#compare(tests)]),
    );
    this.#ofWatchers = ofWatchers;
    // what is left of one that is known to be in trouble says nothing about a node
    const isInTrouble = (id: number): boolean => this.#seen.open.some(({ subject }) => subject === `watcher:${id}`);
    const failing = [...ofWatchers].filter(
      ([id, { works, fails }]) =>
        works.length === 0 &&
        fails.length > 0 &&
        (isInTrouble(id) || distinct(fails.map(({ node }) => node)).length >= 2),
    );
    const [only] = failing;
    // from several places it is not a matter of the place
    if (failing.length !== 1 || !only) return;
    const [id, { fails, isWaiting }] = only;
    const others = [...ofWatchers].filter(([other]) => other !== id);
    const alone = others.length === 0;
    if (isWaiting || (!alone && others.every(([, { works }]) => works.length === 0))) {
      this.#doubtful.add(id);
      return;
    }
    const aloneInChina = this.#inChina.has(id) && !others.some(([other]) => this.#inChina.has(other));
    const rest = { trouble: 'cut_off', alone, ...(aloneInChina && { aloneInChina }) } as const;
    const name: Subject = `watcher:${id}`;
    // one that has stopped testing says so, and what it said before that is the same fault
    if (!this.findings.has(faultName({ place: 'watcher', subject: name }))) {
      const detail = { ...detailOf(fails), entries: [], ...rest };
      this.#add('watcher', name, { since: changeBegan(fails), affected: [], detail });
    }
    this.#tests = this.#tests.filter(({ watcher }) => watcher !== id);
  }

  /** That nobody watches, or nobody in China, is nothing that the operator should find out by themselves. */
  #lookAtThoseThatAreOff(): void {
    const on = this.#seen.watchers.filter(({ heardAt }) => heardAt > 0);
    for (const [subject, belongs] of [
      ['watchers:all', () => true],
      ['watchers:china', ({ inChina }: { readonly inChina: boolean }) => inChina],
    ] as const) {
      const off = this.#seen.off.filter(belongs);
      if (off.length === 0 || on.some(belongs)) continue;
      const since = Math.max(...off.map((one) => one.since));
      this.#add('watcher', subject, { since, affected: [], detail: {} });
      return;
    }
  }

  /** A watcher that speaks can still test nothing, for example because it was given nothing to test. */
  #lookAtWorkOf({ id, onSince, awakeSince }: Watcher): void {
    const { now, tests, nodes, listening } = this.#seen;
    if (!nodes.some((node) => this.#hasFaults(node.id) && !this.#isSilent(node.lastCheckIn))) return;
    const last = tests.reduce(
      (newest, test) =>
        test.watcher === id && this.#hasFaults(test.node) && !isAhead(test.at, now)
          ? Math.max(newest, test.at)
          : newest,
      Math.max(awakeSince, onSince),
    );
    const idle = now - Math.max(last, listening.since);
    this.#isIdleSoon ||= awakeSince > 0 && idle >= times.quiet && idle < times.silence;
    if (awakeSince === 0 || idle < times.silence) return;
    this.#add('watcher', `watcher:${id}`, { since: last, affected: [], detail: { trouble: 'idle' } });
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
    return {
      all: this.#compare(tests),
      inside: this.#compare(tests.filter(({ watcher }) => this.#inChina.has(watcher))),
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
    const ways = nodes.map(this.#compare);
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
      return first !== undefined && first > at && this.#seen.now - first < times.turn;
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
    this.#views.set(node, { ...view, tests, isHeld, explainedBy });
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
    const { now, listening, open } = this.#seen;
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

  get held(): number[] {
    return [...this.#views].flatMap(([node, { isHeld, tests }]) =>
      isHeld && tests.some(({ failures }) => failures >= failuresOfAFault) ? [node] : [],
    );
  }

  judge(open: Open): Judgement {
    const exact = this.findings.get(faultName(open));
    if (exact) return { state: 'present', finding: exact };
    if (open.unstable === true) {
      const same = [...this.findings.values()].find(({ subject }) => subject === open.subject);
      if (same) return { state: 'present', finding: same };
    }
    const [kind, id = ''] = open.subject.split(/:(.*)/s);
    if (kind === 'node') return this.#judgeNode(open, Number(id));
    if (kind === 'entry') return this.#judgeEntry(open, id);
    if (kind === 'watcher') return this.#judgeWatcher(Number(id));
    if (kind === 'watchers') return this.#judgeThoseThatAreOff(id === 'china' ? 'watchers:all' : 'watchers:china');
    if (kind === 'page') return this.#judgePage(Number(id) - 1);
    return this.#judgePanel(this.#seen.nodes.filter((node) => this.#hasFaults(node.id)));
  }

  /**
   * What the watchers that saw a fault say about it now. Only they can say that it is over, because it works for all
   * others anyway. `away`: one that says nothing about it, for an hour at most, and after that it is as if it were
   * switched off. Undefined: everybody can say it.
   */
  #thoseWhoSawIt({
    place,
    subject,
    detail,
  }: Open): { readonly tests: readonly Tested[]; readonly away: readonly number[] } | undefined {
    const [kind, id = ''] = subject.split(/:(.*)/s);
    const isPartly = kind === 'node' ? isOfSome(place) : kind === 'entry' && place === 'china';
    if (!isPartly) return undefined;
    const { now, listening, watchers, tests } = this.#seen;
    const sawIt = watchers.filter((one) => detail?.watchers?.includes(one.id) ?? (place !== 'china' || one.inChina));
    const isAbout = (test: Tested): boolean =>
      kind === 'entry'
        ? test.entry === id
        : test.node === Number(id) && (place !== 'entry' || detail?.entries?.includes(test.entry) !== false);
    const said = this.#tests.filter((test) => isAbout(test) && sawIt.some((one) => one.id === test.watcher));
    const away = sawIt.filter((one) => {
      if (said.some(({ watcher }) => watcher === one.id)) return false;
      const last = Math.max(0, ...tests.filter((test) => test.watcher === one.id && isAbout(test)).map(({ at }) => at));
      return now - lastHeard(last, Math.max(listening.since, one.onSince), now) < times.hour;
    });
    return { tests: said, away: away.map((one) => one.id) };
  }

  /**
   * It is there as others see it now. Nobody forgets those that saw it too and say nothing for now, also when it is in
   * another place than before.
   */
  #rememberThoseAway(open: Open): void {
    const away = this.#thoseWhoSawIt(open)?.away ?? [];
    if (away.length === 0) return;
    for (const place of faultPlaces.filter(isOfSome)) {
      const name = faultName({ place, subject: open.subject });
      const finding = this.findings.get(name);
      if (!finding) continue;
      const watchers = numbers([...(finding.detail.watchers ?? []), ...away]);
      this.findings.set(name, { ...finding, detail: { ...finding.detail, watchers } });
    }
  }

  /** What those say who saw it. Undefined: everybody can say something about it. */
  #askThoseWhoSawIt(open: Open): Judgement | undefined {
    const sawIt = this.#thoseWhoSawIt(open);
    if (!sawIt) return undefined;
    if (sawIt.away.length > 0) return { state: 'unseen' };
    if (sawIt.tests.length === 0) return { state: 'dropped', reason: 'not_watched' };
    const { works, fails, isWaiting } = this.#compare(sawIt.tests);
    // one whose last word is older than the good news of another one may be silent already, and nobody knows it yet
    const upToDate = new Set([...works, ...fails].map(({ watcher }) => watcher));
    const isConfirmed = sawIt.tests.every(({ watcher }) => upToDate.has(watcher));
    if (works.length > 0 && isConfirmed) return goodNews(works);
    if (fails.length > 0) return { state: 'failing' };
    if (isWaiting) return { state: 'waiting' };
    return { state: works.length > 0 ? 'unseen' : 'unknown' };
  }

  #judgeNode(open: Open, id: number): Judgement {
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
    if (view?.explainedBy !== undefined) return { state: 'taken_in', by: view.explainedBy };
    const moved = (['china', 'entry', 'watcher'] as const)
      .map((place): FaultName => `${place}/node:${id}`)
      .find((name) => this.findings.has(name));
    if (moved !== undefined) return { state: 'taken_in', by: moved };
    const said = this.#askThoseWhoSawIt(open);
    if (said?.state === 'unknown' && view?.isHeld === true) return { state: 'waiting' };
    if (said) return said;
    if (!view) return { state: 'unknown' };
    const { works, fails, isWaiting } = view.all;
    if (works.length > 0) return goodNews(works);
    if (fails.length > 0) return { state: 'failing' };
    return { state: isWaiting || view.isHeld ? 'waiting' : 'unknown' };
  }

  #judgeEntry(open: Open, entry: string): Judgement {
    const { place, detail } = open;
    const moved = (['entry', 'china'] as const)
      .map((other): FaultName => `${other}/entry:${entry}`)
      .find((name) => this.findings.has(name));
    if (moved !== undefined) return { state: 'taken_in', by: moved };
    const view = this.#entries.get(entry);
    if (!view) {
      const last = Math.max(0, ...this.#seen.tests.filter((test) => test.entry === entry).map(({ at }) => at));
      // those that could still see it test other things, and not this
      const others = this.#tests.filter(
        ({ watcher }) => place === 'entry' || detail?.watchers?.includes(watcher) !== false,
      );
      if (others.length > 0 && this.#seen.now - last >= times.forgotten)
        return { state: 'dropped', reason: 'not_tested' };
    }
    const said = this.#askThoseWhoSawIt(open);
    if (said) return said.state === 'failing' ? { state: 'waiting' } : said;
    if (!view) return { state: 'unknown' };
    const { works, fails, isWaiting } = view.all;
    if (works.length > 0) return goodNews(works);
    return { state: isWaiting || fails.length > 0 ? 'waiting' : 'unknown' };
  }

  /** That it speaks again is not enough: it is there to test nodes, so only a connection that works is good news. */
  #judgeWatcher(id: number): Judgement {
    const watcher = this.#seen.watchers.find((one) => one.id === id);
    if (!watcher) return { state: 'dropped', reason: 'deleted' };
    const all: FaultName = 'panel/panel';
    // by the clock alone: that nobody could be heard for a while does not mean that it has spoken
    if (this.#isSilent(watcher.heardAt, 0)) {
      return this.findings.has(all) ? { state: 'taken_in', by: all } : { state: 'waiting' };
    }
    const works = this.#ofWatchers.get(id)?.works ?? [];
    return works.length > 0 ? goodNews(works) : { state: 'waiting' };
  }

  /** `other`: the same about all watchers, or about those in China. */
  #judgeThoseThatAreOff(other: 'watchers:all' | 'watchers:china'): Judgement {
    const { watchers, off, now } = this.#seen;
    const by: FaultName = `watcher/${other}`;
    if (this.findings.has(by)) return { state: 'taken_in', by };
    if (watchers.length === 0 && off.length === 0) return { state: 'dropped', reason: 'deleted' };
    return { state: 'gone', news: now, at: now, until: now };
  }

  #judgePage(index: number): Judgement {
    const came = this.#tests.filter(({ failures, pages }) => failures === 0 && pages[index] !== false);
    // the connection has worked for longer, which says nothing about the page
    return came.length > 0 ? goodNews(came, ({ at }) => at) : { state: 'unknown' };
  }

  /** Whether one of these nodes has checked in again. */
  #judgePanel(nodes: readonly WatchedNode[]): Judgement {
    const { now } = this.#seen;
    const newest = Math.max(0, ...nodes.map(({ lastCheckIn }) => lastHeard(lastCheckIn, 0, now)));
    if (newest === 0 || now - newest >= times.silence) return { state: 'unknown' };
    return { state: 'gone', news: newest, at: newest, until: newest };
  }
}

/** Says what is broken and where, from what all watchers, the check-ins and the measurements say at one moment. */
export function diagnose(seen: Seen): Diagnosis {
  const round = new Round(seen);
  const { findings, isSettling, held } = round;
  return { findings, isSettling, held, judge: (open) => round.judge(open) };
}
