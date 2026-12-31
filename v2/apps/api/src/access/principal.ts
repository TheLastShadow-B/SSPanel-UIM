import type { Level, Module } from '@panel/contract';

/** What someone may do. 'full' includes modules that are added later; every other choice stays as it was made. */
export type Grants = 'full' | Readonly<Partial<Record<Module, Level>>>;

/** Who is calling, once that is certain. */
export interface Principal {
  /** Names the caller in logs and records, such as "customer:12" or "agent:3". Never an email address or a key. */
  readonly id: string;
  readonly grants: Grants;
  /** The account, when the caller is signed in to the panel. An agent has none. */
  readonly customer?: { readonly id: number };
  /** The account is banned. It may ask for its session and end it, and nothing else. */
  readonly banned?: boolean;
  /** Identifies the login, when it came with a cookie. The token against forged requests is made from it. */
  readonly session?: string;
}

/** What a request shows to say who sent it. A request with a key is judged by the key alone. */
export type Credentials =
  | { readonly kind: 'key'; readonly key: string }
  | { readonly kind: 'cookies'; readonly cookies: Readonly<Record<string, string>> };

/** What a request says about where it comes from. Never log either of them. */
export interface Sender {
  /** As `canonicalAddress` writes it. */
  readonly address: string;
  /** The name that the browser gives itself (User-Agent), or an empty text. */
  readonly browser: string;
}
export const browserOf = (headers: Headers): string => headers.get('user-agent') ?? '';

/** Finds out who is calling. Returns undefined when the key or the login is not, or no longer, valid. */
export type Authenticate = (credentials: Credentials, sender: Sender) => Promise<Principal | undefined>;

export function allows(grants: Grants, module: Module, level: Level): boolean {
  if (grants === 'full') return true;
  const granted = grants[module];
  return granted === 'edit' || granted === level;
}
