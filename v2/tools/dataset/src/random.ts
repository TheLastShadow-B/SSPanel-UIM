import { createHash } from 'node:crypto';

/** Numbers that look random and depend on nothing but the seed and the name: xoshiro128**, whole numbers only. */
export class Random {
  readonly #state: Uint32Array;

  /** Every part of the dataset has its own name, so that more rows in one part leave the others as they are. */
  constructor(seed: number, name: string) {
    const start = createHash('sha256').update(`${seed}/${name}`).digest();
    this.#state = Uint32Array.from([0, 4, 8, 12], (at) => start.readUInt32LE(at));
  }

  /** From 0 to 2^32 - 1. */
  next(): number {
    const state = this.#state;
    const [a = 0, b = 0, c = 0, d = 0] = state;
    const turn = (value: number, by: number): number => (value << by) | (value >>> (32 - by));
    const result = Math.imul(turn(Math.imul(b, 5), 7), 9) >>> 0;
    const [c1, d1] = [c ^ a, d ^ b];
    state.set([a ^ d1, b ^ c1, c1 ^ (b << 9), turn(d1, 11)]);
    return result;
  }

  /** A whole number between these two, both included. They may be at most a million apart. */
  whole(from: number, to: number): number {
    return from + Math.floor((this.next() * (to - from + 1)) / 2 ** 32);
  }

  /** True so many times in a hundred. */
  percent(share: number): boolean {
    return this.whole(1, 100) <= share;
  }

  pick<T>(list: readonly [T, ...T[]]): T {
    return list[this.whole(0, list.length - 1)] ?? list[0];
  }

  /** Two different places in a list of this length, which is at least 2. */
  twoOf(length: number): readonly [number, number] {
    const first = this.whole(0, length - 1);
    return [first, (first + this.whole(1, length - 1)) % length];
  }

  /** A number of bytes: mostly some gigabytes, sometimes next to nothing. */
  bytes(): bigint {
    return BigInt(this.next()) * BigInt(this.whole(0, 64));
  }

  hex(length: number): string {
    let text = '';
    while (text.length < length) text += this.next().toString(16).padStart(8, '0');
    return text.slice(0, length);
  }
}
