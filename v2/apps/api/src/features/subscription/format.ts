import type { PhpArrayValue, PhpKey, PhpValue } from '@panel/legacy';
import type { Customer } from './customer.ts';

/** A node as this customer gets to see it. */
export interface SubscribedNode {
  readonly name: string;
  /** The number of its protocol: the column `sort`. */
  readonly kind: number;
  /** What the app connects to. Behind an entry that nodes share, it is the entry of the customer's group. */
  readonly server: string;
  /** The column `custom_config`. It is written by hand, so expect any value at any place, or null instead of all. */
  readonly settings: PhpValue;
}

/** Everything about the customer that a format writes down. */
export interface Subscription {
  readonly customer: Customer;
  /** In the order in which the app shows them. */
  readonly nodes: readonly SubscribedNode[];
  /** The customer's address without the format behind it: https://example.com/sub/<token> */
  readonly link: string;
}

/** What the operator can change about a format: everything around the nodes. */
export interface Profile {
  readonly config: PhpArrayValue;
  /** The groups of `groupConfig` that every node is added to. */
  readonly groupIndexes: readonly PhpKey[];
  readonly groupConfig: PhpArrayValue;
}

export type ProfileName = 'clash' | 'stash';

interface AnyFormat {
  /** As in the address. */
  readonly name: string;
  readonly contentType: string;
}

/**
 * One way of writing a subscription. What `write` throws becomes the answer 500. Bytes are for a file with half of a
 * character in it: PHP takes the first byte of a text where a list was expected, and text cannot hold that.
 */
export type Format = AnyFormat &
  (
    | { readonly profile: ProfileName; readonly write: (subscription: Subscription, profile: Profile) => string }
    | { readonly profile?: undefined; readonly write: (subscription: Subscription) => string | Uint8Array }
  );
