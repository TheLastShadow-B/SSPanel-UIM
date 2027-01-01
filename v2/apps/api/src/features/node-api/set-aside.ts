import { PhpFloat, type PhpValue } from '@panel/legacy';
import type { Log } from '../../log/log.ts';
import { field } from './reports.ts';

/**
 * Why a part of an entry of a report of traffic was set aside. The first three mean that no customer is billed for it.
 * With the last one the customer is billed, and only the log of the hours lacks it. `configuration.md` explains them.
 */
export type Reason = 'customer-unknown' | 'amount-unreadable' | 'amount-out-of-range' | 'day-damaged';

/** So many entries are named, whatever the size of the report. */
const mostEntries = 20;
/** The digits of the largest number that a table holds. */
const mostDigits = 20;
const isNumber = /^[+-]?[0-9]+(?:\.[0-9]+)?(?:e[+-]?[0-9]+)?$/i;

/** A value for the log. Only a number is repeated: any other text can be everything, also a secret. */
function shown(value: PhpValue): string | null {
  if (value === null) return null;
  if (Array.isArray(value)) return 'a list';
  const text = value instanceof PhpFloat ? String(value.value) : typeof value === 'object' ? undefined : String(value);
  if (text === undefined) return 'an object';
  if (typeof value === 'string' && !isNumber.test(text)) return 'a text';
  return text.length > mostDigits ? `${text.slice(0, mostDigits)}…` : text;
}

/** What a report of traffic says that could not be written down. Everything else in it was. */
export class SetAside {
  readonly #entries: Readonly<Record<'customer' | 'u' | 'd' | 'reason', string | null>>[] = [];
  #count = 0;
  #notBilled = 0;
  #isNodeFull = false;

  add(entry: PhpValue, reason: Reason): void {
    this.#count++;
    if (reason !== 'day-damaged') this.#notBilled++;
    if (this.#entries.length === mostEntries) return;
    const [customer, u, d] = [field(entry, 'user_id'), field(entry, 'u'), field(entry, 'd')].map(shown);
    this.#entries.push({ customer: customer ?? null, u: u ?? null, d: d ?? null, reason });
  }

  /** The total of the node cannot take the sum of the report, and stays as it was. */
  nodeIsFull(): void {
    this.#isNodeFull = true;
  }

  /** One line for the whole report, or none when nothing was set aside. */
  write(log: Log, node: string): void {
    if (this.#count === 0 && !this.#isNodeFull) return;
    log.warn(
      {
        node: Number(node),
        count: this.#count,
        notBilled: this.#notBilled,
        ...(this.#isNodeFull && { nodeTotal: 'out-of-range' }),
        entries: this.#entries,
      },
      'a part of a report of traffic was set aside',
    );
  }
}
