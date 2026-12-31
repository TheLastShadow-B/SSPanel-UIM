import { createHash } from 'node:crypto';

/** Values that look random and are the same every time for the same name. */
export class Random {
  readonly #name: string;
  #turn = 0;

  constructor(...name: readonly (string | number)[]) {
    this.#name = name.join('/');
  }

  /** From 0 up to, but not including, 1. */
  fraction(): number {
    const digest = createHash('sha256').update(`${this.#name}/${this.#turn++}`).digest();
    return digest.readUIntBE(0, 6) / 2 ** 48;
  }

  /** A whole number, both ends included. */
  whole(min: number, max: number): number {
    return min + Math.floor(this.fraction() * (max - min + 1));
  }

  chance(probability: number): boolean {
    return this.fraction() < probability;
  }

  one<T>(from: readonly [T, ...T[]]): T {
    return from[this.whole(0, from.length - 1)] ?? from[0];
  }
}
