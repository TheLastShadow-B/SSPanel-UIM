/** What to do with a part smaller than the smallest unit. `half-up` rounds a half away from zero. */
export type Rounding = 'half-up' | 'down';

/**
 * An exact amount of money, held as a whole number of the smallest unit (two decimal places).
 * It is read from and written as a decimal string, the way the database stores it. There is
 * no way in or out through a floating-point number.
 */
export class Money {
  static readonly zero = new Money(0n);

  readonly #minor: bigint;

  private constructor(minor: bigint) {
    this.#minor = minor;
  }

  /** Reads "12", "12.3", "12.34" or "-12.34"; anything else is an error. */
  static parse(text: string): Money {
    const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(text);
    if (!match) throw new RangeError('not an amount of money with at most two decimal places');
    const [, sign, whole = '', fraction = ''] = match;
    const minor = BigInt(whole + fraction.padEnd(2, '0'));
    return new Money(sign === '-' ? -minor : minor);
  }

  static ofMinor(minor: bigint): Money {
    return new Money(minor);
  }

  get minor(): bigint {
    return this.#minor;
  }

  plus(other: Money): Money {
    return new Money(this.#minor + other.#minor);
  }

  minus(other: Money): Money {
    return new Money(this.#minor - other.#minor);
  }

  /** The part numerator/denominator of this amount, for percentages and shares of a period. */
  share(numerator: bigint, denominator: bigint, rounding: Rounding): Money {
    if (denominator <= 0n) throw new RangeError('the denominator must be positive');
    const product = this.#minor * numerator;
    const quotient = product / denominator;
    const rest = product % denominator;
    const twiceRest = rest < 0n ? -2n * rest : 2n * rest;
    if (rounding === 'down' || twiceRest < denominator) return new Money(quotient);
    return new Money(product < 0n ? quotient - 1n : quotient + 1n);
  }

  /** Negative, zero or positive, as `Array.prototype.sort` expects. */
  compare(other: Money): -1 | 0 | 1 {
    if (this.#minor === other.#minor) return 0;
    return this.#minor < other.#minor ? -1 : 1;
  }

  toString(): string {
    const digits = (this.#minor < 0n ? -this.#minor : this.#minor).toString().padStart(3, '0');
    return `${this.#minor < 0n ? '-' : ''}${digits.slice(0, -2)}.${digits.slice(-2)}`;
  }

  toJSON(): string {
    return this.toString();
  }
}
