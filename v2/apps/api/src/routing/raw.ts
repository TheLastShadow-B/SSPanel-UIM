import type { Unit } from '@panel/db';
import type { Services } from '../services.ts';
import type { Log } from '../log/log.ts';

/** An answer whose status, headers and body are sent as they are here. */
export interface RawReply {
  readonly status: number;
  /** In this order and spelling, repeated names included. */
  readonly headers: readonly (readonly [name: string, value: string])[];
  readonly body: string | Uint8Array;
}

export interface RawCall {
  readonly params: Readonly<Record<string, string>>;
  /** Address, method and headers as they came. Read the body with `body()`, which knows the limit. */
  readonly request: Request;
  /** The address of whoever sent it, as it was written; see `PANEL_TRUSTED_PROXIES`. Never log it. */
  readonly address: string;
  /** The bytes of the body. Throws a ProblemError `body_too_large` above the mount's limit. */
  readonly body: () => Promise<Uint8Array>;
  readonly services: Services;
  /** The database, for this request alone. */
  readonly db: Unit;
  /** Writes with the request's id. Never log a header, an address or a body. */
  readonly log: Log;
}

export type RawHandler = (call: RawCall) => Promise<RawReply> | RawReply;

/**
 * Addresses whose answers are laid down byte by byte. Nothing of the API is applied to them: no error
 * format, no added header, no JSON. Node adds only what HTTP itself needs: Date, Connection, Keep-Alive,
 * and Transfer-Encoding when there is no Content-Length.
 */
export interface RawMount {
  /** Such as /mod_mu. Everything below it belongs to this mount. */
  readonly prefix: `/${string}`;
  /** Who can use it and what makes sure of that, since the permission check of the API is not applied. */
  readonly guardedBy: string;
  /** The largest body in bytes. */
  readonly bodyLimit: number;
  readonly routes: readonly {
    readonly method: 'get' | 'post' | 'put' | 'patch' | 'delete';
    /** Below the prefix, with parameters in braces: /nodes/{id}/info */
    readonly path: `/${string}`;
    readonly handle: RawHandler;
  }[];
  /** Answers every address and method below the prefix that no route has. */
  readonly otherwise: RawHandler;
  /** The answer when a handler threw. The error is in the log already. */
  readonly failure: (error: unknown) => RawReply;
}
