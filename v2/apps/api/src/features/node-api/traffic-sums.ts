import { fromWholeColumn, inWholeColumn, phpFloat, phpProduct, phpSum, type PhpNumber } from '@panel/legacy';

/** The bytes that a customer sent and received through a node, as the node counted them. */
export interface Traffic {
  readonly u: PhpNumber;
  readonly d: PhpNumber;
}

/** What the row of a customer says about traffic. */
export interface Counters {
  readonly u: bigint;
  readonly d: bigint;
  readonly transfer_total: bigint;
  readonly transfer_today: bigint;
}

/**
 * The bytes are added in the program and in this order. MariaDB would calculate with floats of its own, and what
 * comes out has to be what the old panel wrote: with a rate the sum is a float, which keeps 14 digits on its way to
 * the database.
 */
const plus = (column: bigint, ...bytes: readonly PhpNumber[]): bigint =>
  inWholeColumn(bytes.reduce<PhpNumber>((sum, more) => phpSum(sum, more), fromWholeColumn(column)));

/** What is calculated, or nothing when a number in it does not fit into its column. */
function ifItFits<T>(calculate: () => T): T | undefined {
  try {
    return calculate();
  } catch (error) {
    if (error instanceof RangeError) return undefined;
    throw error;
  }
}

/** Traffic that a customer used through a node with this rate. Undefined when a number no longer fits into the row. */
export const withTraffic = (before: Counters, { u, d }: Traffic, rate: number): Counters | undefined =>
  ifItFits(() => {
    const [billedU, billedD] = [phpProduct(u, phpFloat(rate)), phpProduct(d, phpFloat(rate))];
    return {
      // what is held against the customer's quota
      u: plus(before.u, billedU),
      d: plus(before.d, billedD),
      transfer_today: plus(before.transfer_today, billedU, billedD),
      // what really went through, whatever the rate
      transfer_total: plus(before.transfer_total, u, d),
    };
  });

/** What went through a node after a report, never multiplied with the rate. Undefined when it does not fit. */
export const withReport = (bandwidth: bigint, sum: PhpNumber): bigint | undefined =>
  ifItFits(() => plus(bandwidth, sum));
