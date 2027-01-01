import type { Clock } from '@panel/core';

/** How many password checks there may be, at one time and waiting. */
export interface Room {
  /** Checks at one time, for everybody. */
  readonly shared: number;
  /** Checks at one time besides those, only for browsers that are known. */
  readonly reserved: number;
  /** How many may wait for each of these places. */
  readonly waiting: number;
  /** How many tries of one sender may be under way, from the first look at it to the answer. */
  readonly each: number;
  /** The same for a sender that many customers share. */
  readonly eachShared: number;
  /** Every so many turns the one that has waited longest is next, whatever is held against it. */
  readonly longestEvery: number;
}

/**
 * A check is slow on purpose: about a quarter of a second for what PHP 8.4 writes. Three at one time leave one of
 * Node's four threads to the rest of the program. With 12 waiting for each place, the last one waits 3 seconds.
 */
const usual: Room = { shared: 2, reserved: 1, waiting: 12, each: 3, eachShared: 10, longestEvery: 4 };

/** Whose try it is, as far as the queue is concerned. */
export interface Sender {
  /** Tries with the same name count together. */
  readonly name: string;
  /** It is a browser that has signed in to the account before. Those have a line and a place of their own. */
  readonly isKnown: boolean;
  /** Many customers share it, such as the address of a node. It may do more, and less is held against it. */
  readonly isShared: boolean;
  /** The larger network that it lies in, if one person may have many senders there. */
  readonly site?: string | undefined;
}

/** After how many seconds a try that was refused may come again. */
export const comeAgain = { underWay: 2, full: 3 } as const;

/** For how long something is held against a sender. */
const heldForMs = 15 * 60 * 1000;
/** How many customers a shared sender stands for. */
const sharedBy = 10;
/**
 * How many senders a whole site is worth: a tenth of what the others there did is held against each of them. So
 * somebody who owns one gets no further with its 65,536 networks than with ten. More would be hard on neighbours: with
 * some providers a site holds many customers.
 */
const siteIsWorth = 10;
/**
 * What a refusal weighs next to a wrong password. It is nobody's fault, so it only decides among those that are
 * otherwise equal: an attack from many addresses that waits politely has been refused before, a new customer has not.
 */
const refusal = 0.001;
/** About how many senders something is held at one time, and about how many sites. */
const mostRecords = 10_000;

/** A try that waited lost its place, to a better one or because its sender has gone. */
export class OutOfLine extends Error {
  override readonly name = 'OutOfLine';
}

/** A try that was let in. */
export interface Place {
  /** Waits for its turn, does the check, and makes room for the next one. Throws `OutOfLine` when no turn comes. */
  check<T>(work: () => Promise<T>): Promise<T>;
  /** The try is over. A wrong password is held against its sender. */
  leave(result: 'wrong password' | 'anything else'): void;
}

/** What a waiting try holds: the place that it was given, once it has one. */
interface Turn {
  readonly sender: Sender;
  readonly begins: PromiseWithResolvers<undefined>;
  place: 'shared' | 'reserved' | undefined;
}

interface Line {
  readonly waiting: Set<Turn>;
  /** How many turns it has given. */
  turns: number;
}

/** What is held against a sender. */
interface Conduct {
  readonly since: number;
  count: number;
  /** When it was told to come again. */
  notBefore: number;
}

/** What is held against whom. The one that began longest ago is forgotten first when there are too many. */
class Records {
  readonly #conduct = new Map<string, Conduct>();

  of(name: string, now: number): Conduct | undefined {
    const conduct = this.#conduct.get(name);
    return conduct && now - conduct.since < heldForMs ? conduct : undefined;
  }

  toChange(name: string, now: number): Conduct {
    const known = this.of(name, now);
    if (known) return known;
    // taken out first, so that the order is the one in which they began
    this.#conduct.delete(name);
    const [oldest] = this.#conduct.keys();
    if (oldest !== undefined && this.#conduct.size >= mostRecords) this.#conduct.delete(oldest);
    const conduct = { since: now, count: 0, notBefore: 0 };
    this.#conduct.set(name, conduct);
    return conduct;
  }
}

/**
 * Keeps password checks from taking the whole program, and lets those go first who have done the least to be held
 * against them: wrong passwords, and coming again sooner than they were told. An attack does both all the time, and a
 * customer hardly ever. Among equals the one that was refused less often is better. When the line is full, a better
 * one takes the place of the worst that waits.
 *
 * There are two lines, one for browsers that have signed in to the account before and one for everybody else. All of
 * this is only about who goes first; what refuses for longer are the limits in Redis.
 */
export class PasswordQueue {
  readonly #room: Room;
  readonly #realTime: Clock;
  readonly #lines: { readonly known: Line; readonly others: Line } = {
    known: { waiting: new Set(), turns: 0 },
    others: { waiting: new Set(), turns: 0 },
  };
  readonly #taken = { shared: 0, reserved: 0 };
  readonly #underWay = new Map<string, number>();
  readonly #senders = new Records();
  /** Apart from the senders, so that somebody with very many of those cannot make the program forget their site. */
  readonly #sites = new Records();

  constructor(realTime: Clock, room: Partial<Room> = {}) {
    this.#realTime = realTime;
    this.#room = { ...usual, ...room };
  }

  /**
   * Lets a try in, or says at once why not: its sender has enough under way, or the line is full of others that are no
   * worse. A try whose sender goes away while it waits leaves the line; `whenGone` is asked only for a try that is in.
   */
  enter(sender: Sender, whenGone?: () => AbortSignal): Place | 'under way' | 'full' {
    const { name, isKnown, isShared } = sender;
    const now = this.#realTime.now().getTime();
    if (now < (this.#senders.of(name, now)?.notBefore ?? 0)) this.#hold(sender, 1, now);
    const underWay = this.#underWay.get(name) ?? 0;
    if (underWay >= (isShared ? this.#room.eachShared : this.#room.each)) {
      this.#tellToWait(sender, comeAgain.underWay, now);
      return 'under way';
    }
    const line = isKnown ? this.#lines.known : this.#lines.others;
    if (line.waiting.size >= this.#room.waiting * (isKnown ? this.#room.reserved : this.#room.shared)) {
      const worst = this.#worstOf(line, now);
      if (!worst || this.#held(sender, now) >= this.#held(worst.sender, now)) {
        this.#tellToWait(sender, comeAgain.full, now);
        return 'full';
      }
      this.#tellToWait(worst.sender, comeAgain.full, now);
      this.#putOut(line, worst);
    }

    this.#underWay.set(name, underWay + 1);
    const turn: Turn = { sender, begins: Promise.withResolvers(), place: undefined };
    // it can lose its place before anybody waits for the turn
    turn.begins.promise.catch(() => undefined);
    line.waiting.add(turn);
    const hasGone = (): void => {
      if (!line.waiting.has(turn)) return;
      // otherwise coming and going would fill the line at no cost
      this.#hold(sender);
      this.#putOut(line, turn);
    };
    const gone = whenGone?.();
    gone?.addEventListener('abort', hasGone, { once: true });
    if (gone?.aborted === true) hasGone();
    this.#callNext();

    const giveBack = (): void => {
      line.waiting.delete(turn);
      if (turn.place) this.#taken[turn.place]--;
      turn.place = undefined;
      this.#callNext();
    };
    let isOver = false;
    return {
      check: async (work) => {
        await turn.begins.promise;
        try {
          return await work();
        } finally {
          giveBack();
        }
      },
      leave: (result) => {
        if (isOver) return;
        isOver = true;
        gone?.removeEventListener('abort', hasGone);
        if (result === 'wrong password') this.#hold(sender);
        giveBack();
        const left = (this.#underWay.get(name) ?? 1) - 1;
        if (left > 0) this.#underWay.set(name, left);
        else this.#underWay.delete(name);
      },
    };
  }

  /** Gives the free places away. Known browsers get a shared one only when nobody else waits for it. */
  #callNext(): void {
    const { known, others } = this.#lines;
    const give = (place: 'shared' | 'reserved', ...lines: readonly Line[]): void => {
      while (this.#taken[place] < this.#room[place]) {
        const line = lines.find(({ waiting }) => waiting.size > 0);
        const turn = line && this.#nextOf(line);
        if (!line || !turn) return;
        line.waiting.delete(turn);
        turn.place = place;
        this.#taken[place]++;
        turn.begins.resolve(undefined);
      }
    };
    give('reserved', known);
    give('shared', others, known);
  }

  /** The best of those that wait, and among equals the one that came first. Now and then the first of all. */
  #nextOf(line: Line): Turn | undefined {
    const now = this.#realTime.now().getTime();
    const [first] = line.waiting;
    line.turns++;
    if (line.turns % this.#room.longestEvery === 0) return first;
    let [best, least] = [first, Number.POSITIVE_INFINITY];
    for (const turn of line.waiting) {
      const held = this.#held(turn.sender, now);
      if (held < least) [best, least] = [turn, held];
    }
    return best;
  }

  /** The worst of those that wait, and among equals the one that came last. */
  #worstOf(line: Line, now: number): Turn | undefined {
    let worst: Turn | undefined;
    let most = 0;
    for (const turn of line.waiting) {
      const held = this.#held(turn.sender, now);
      if (held >= most) [worst, most] = [turn, held];
    }
    return worst;
  }

  #putOut(line: Line, turn: Turn): void {
    line.waiting.delete(turn);
    turn.begins.reject(new OutOfLine());
  }

  /** How much is held against a sender. One that is new to the program has done nothing, but its site may have. */
  #held({ name, isShared, site }: Sender, now: number): number {
    const own = this.#senders.of(name, now)?.count ?? 0;
    const together = site === undefined ? own : (this.#sites.of(site, now)?.count ?? 0);
    return (own + Math.max(0, together - own) / siteIsWorth) / (isShared ? sharedBy : 1);
  }

  #hold({ name, site }: Sender, weight = 1, now = this.#realTime.now().getTime()): void {
    this.#senders.toChange(name, now).count += weight;
    if (site !== undefined) this.#sites.toChange(site, now).count += weight;
  }

  #tellToWait(sender: Sender, seconds: number, now: number): void {
    this.#hold(sender, refusal, now);
    // half a second too soon is no matter: clocks and lines differ
    this.#senders.toChange(sender.name, now).notBefore = now + seconds * 1000 - 500;
  }
}
