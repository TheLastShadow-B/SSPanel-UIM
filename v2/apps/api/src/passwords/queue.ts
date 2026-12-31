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
}

/**
 * A check is slow on purpose: about a quarter of a second for what PHP 8.4 writes. Three at one time leave one of
 * Node's four threads to the rest of the program. With 12 waiting for each place, the last one waits 3 seconds.
 */
const usual: Room = { shared: 2, reserved: 1, waiting: 12, each: 3 };

/** A try that was let in. */
export interface Place {
  /** Waits for its turn, does the check, and makes room for the next one. */
  check<T>(work: () => Promise<T>): Promise<T>;
  /** The try is over, whatever became of it. */
  leave(): void;
}

/** What a waiting try holds: the place that it was given, once it has one. */
interface Turn {
  readonly begins: PromiseWithResolvers<undefined>;
  place: 'shared' | 'reserved' | undefined;
}

/**
 * Keeps password checks from taking the whole program. There are two lines, one for browsers that have signed in to
 * the account before and one for everybody else, so that an attack from many addresses only fills the second.
 */
export class PasswordQueue {
  readonly #room: Room;
  readonly #lines = { known: new Set<Turn>(), others: new Set<Turn>() };
  readonly #taken = { shared: 0, reserved: 0 };
  readonly #underWay = new Map<string, number>();

  constructor(room: Partial<Room> = {}) {
    this.#room = { ...usual, ...room };
  }

  /**
   * Lets a try in, or says at once why not: its sender has enough under way, or the line is full. Tries with the same
   * `sender` count together.
   */
  enter(sender: string, known: boolean): Place | 'under way' | 'full' {
    const underWay = this.#underWay.get(sender) ?? 0;
    if (underWay >= this.#room.each) return 'under way';
    const line = known ? this.#lines.known : this.#lines.others;
    if (line.size >= this.#room.waiting * (known ? this.#room.reserved : this.#room.shared)) return 'full';

    this.#underWay.set(sender, underWay + 1);
    const turn: Turn = { begins: Promise.withResolvers(), place: undefined };
    line.add(turn);
    this.#callNext();

    const giveBack = (): void => {
      line.delete(turn);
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
      leave: () => {
        if (isOver) return;
        isOver = true;
        giveBack();
        const left = (this.#underWay.get(sender) ?? 1) - 1;
        if (left > 0) this.#underWay.set(sender, left);
        else this.#underWay.delete(sender);
      },
    };
  }

  /** Gives the free places away. Known browsers get a shared one only when nobody else waits for it. */
  #callNext(): void {
    const { known, others } = this.#lines;
    const give = (place: 'shared' | 'reserved', ...lines: readonly Set<Turn>[]): void => {
      while (this.#taken[place] < this.#room[place]) {
        const line = lines.find(({ size }) => size > 0);
        const [turn] = line ?? [];
        if (!line || !turn) return;
        line.delete(turn);
        turn.place = place;
        this.#taken[place]++;
        turn.begins.resolve(undefined);
      }
    };
    give('reserved', known);
    give('shared', others, known);
  }
}
