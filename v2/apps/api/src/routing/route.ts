import type { Scope } from '@panel/contract';
import type { Unit } from '@panel/db';
import type { z } from 'zod';
import type { Principal } from '../access/principal.ts';
import type { Log } from '../log/log.ts';
import type { Services } from '../services.ts';

/**
 * Who may use a route: everyone, a signed-in customer for their own things, or whoever was granted this
 * level of this module. The permission check, the description and the tools of agents all read this entry.
 *
 * 'session' is for the session itself: a banned account is let in too, and somebody who is not, or no longer,
 * signed in arrives without a principal.
 */
export type Access = 'public' | 'customer' | 'session' | Scope;

/** The answers a route gives when it succeeds, by status. `schema: null` is an answer without a body. */
export type Answers = Readonly<Record<number, { readonly description: string; readonly schema: z.ZodType | null }>>;

type Schema = z.ZodType | undefined;
type Fields = z.ZodObject | undefined;

/** What a route says about itself. */
export interface Definition<
  A extends Access = Access,
  P extends Fields = Fields,
  Q extends Fields = Fields,
  B extends Schema = Schema,
  R extends Answers = Answers,
> {
  readonly method: 'get' | 'post' | 'put' | 'patch' | 'delete';
  /** With its parameters in braces: /api/v1/admin/nodes/{id} */
  readonly path: `/api/v1/${string}`;
  readonly access: A;
  /** One line for the description and for agents. */
  readonly summary: string;
  readonly params?: P;
  readonly query?: Q;
  /** A route with a body schema cannot be called without a body. */
  readonly body?: B;
  /**
   * Only a page of the panel may call it, even without a cookie. For a route that signs somebody in: another
   * website could otherwise sign the visitor in to an account of its own.
   */
  readonly onlyFromOwnPages?: true;
  /** The largest body in bytes. 1 MiB if not given. */
  readonly bodyLimit?: number;
  readonly answers: R;
}

/** What a handler gets. Everything in it from outside has been checked against the route's schemas. */
export interface Call<P = unknown, Q = unknown, B = unknown, W = Principal | undefined> {
  readonly params: P;
  readonly query: Q;
  readonly body: B;
  readonly principal: W;
  /** The address of whoever sent the request; see `PANEL_TRUSTED_PROXIES`. Never log it. */
  readonly address: string;
  readonly services: Services;
  /** The database, for this request alone. */
  readonly db: Unit;
  /** Writes with the request's id. Never log a header, a query string or a body. */
  readonly log: Log;
  readonly requestId: string;
  /** For the rare handler that needs a header. Its body has been read already. */
  readonly request: Request;
}

/** What a handler returns. The body is checked against the schema of its status. */
export interface Answer {
  readonly status: number;
  readonly body?: unknown;
  /** More headers, each with one value or several. */
  readonly headers?: Readonly<Record<string, string | readonly string[]>>;
}

type Output<S> = S extends z.ZodType ? z.output<S> : undefined;
type Caller<A> = A extends 'public'
  ? undefined
  : A extends 'customer'
    ? Principal & Required<Pick<Principal, 'customer'>>
    : A extends 'session'
      ? Principal | undefined
      : Principal;
/** A handler may return what it must not change itself, such as a list that is kept in memory. */
type Frozen<T> = T extends readonly (infer U)[]
  ? readonly Frozen<U>[]
  : T extends object
    ? { readonly [K in keyof T]: Frozen<T[K]> }
    : T;
type AnswerOf<R extends Answers> = {
  [S in keyof R]: {
    readonly status: S & number;
    readonly body: R[S] extends { readonly schema: infer T extends z.ZodType } ? Frozen<z.input<T>> : undefined;
    readonly headers?: NonNullable<Answer['headers']>;
  };
}[keyof R];

export interface Route extends Definition {
  readonly handle: (call: Call) => Promise<Answer> | Answer;
}

/** Puts a route together with its handler. List the result in the feature's index.ts. */
export function defineRoute<
  const A extends Access,
  const R extends Answers,
  P extends Fields = undefined,
  Q extends Fields = undefined,
  B extends Schema = undefined,
>(
  definition: Definition<A, P, Q, B, R>,
  handle: (
    call: Call<Output<P>, Output<Q>, Output<B>, Caller<A>>,
  ) => Promise<NoInfer<AnswerOf<R>>> | NoInfer<AnswerOf<R>>,
): Route;
export function defineRoute(definition: Definition, handle: Route['handle']): Route {
  return { ...definition, handle };
}
