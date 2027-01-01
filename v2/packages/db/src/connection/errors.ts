/**
 * What the server's message may tell us: names from the database's own structure, which stand at its end.
 * The rest of a message can hold a value: "Duplicate entry 'someone@example.com' for key 'email'".
 */
const namedAtTheEnd: Readonly<Record<string, RegExp>> = {
  ER_DUP_ENTRY: / for key '([\w$.]+)'$/,
  ER_BAD_NULL_ERROR: /^Column '([\w$]+)' cannot be null$/,
  ER_NO_DEFAULT_FOR_FIELD: /^Field '([\w$]+)' doesn't have a default value$/,
  ER_DATA_TOO_LONG: /^Data too long for column '([\w$]+)' at row \d+$/,
  ER_WARN_DATA_OUT_OF_RANGE: /^Out of range value for column '([\w$]+)' at row \d+$/,
  ER_TRUNCATED_WRONG_VALUE_FOR_FIELD: / for column (?:`[\w$]+`\.)*`([\w$]+)` at row \d+$/,
};

/** What the server says when it takes no connection, or ends one: too many of them, or it is stopping. */
const refusedForNow = new Set([1040, 1053, 1203, 1927]);

/** What this program calls a failure that it found itself. */
const inWords: Readonly<Record<string, string>> = {
  ENOANSWER: 'it gave no answer in time',
  ENOTFREE: 'no connection was free in time',
};

/** A question ran longer than the server lets it. The driver has no name for this number, which only MariaDB uses. */
const statementTimeout = 1969;

const textOf = (error: object, key: string): string | undefined => {
  const value: unknown = Reflect.get(error, key);
  return typeof value === 'string' ? value : undefined;
};

/**
 * Something the database refused, or that went wrong on the way to it. Its message is made here and never
 * holds a value, a statement or a password; the driver's own error, which does, is not kept.
 */
export class DatabaseError extends Error {
  override readonly name = 'DatabaseError';
  /** Such as ER_DUP_ENTRY or ECONNREFUSED. */
  readonly code: string;
  /** The server's number for the code. Undefined when it was not the server that failed. */
  readonly number: number | undefined;
  /** The key or column it is about, where the server names one. */
  readonly about: string | undefined;

  constructor(code: string, number?: number, about?: string) {
    const where = about === undefined ? '' : `, ${about}`;
    const words = inWords[code] === undefined ? '' : `, ${inWords[code]}`;
    super(
      number === undefined
        ? `the database cannot be used: ${code}${words}`
        : `the database refused: ${code} (${number}${where})`,
    );
    this.code = code;
    this.number = number;
    this.about = about;
  }

  /**
   * Whether the server could not be reached, or the connection broke, so that the same work can succeed later.
   * Everything else is a statement or a value that the server refused.
   *
   * It does not say that nothing has happened. When the connection breaks, or falls silent, after a COMMIT or a change
   * outside a transaction was sent, nobody knows whether it took effect.
   */
  get isAway(): boolean {
    if (this.number !== undefined) return refusedForNow.has(this.number);
    return /^(E(?!RR_)[A-Z_]+|PROTOCOL_\w+)$/.test(this.code);
  }

  /** Whether a question took too long, be it that the server ended it or that nothing was heard of it. */
  get isTimeout(): boolean {
    return this.code === 'ENOANSWER' || this.number === statementTimeout;
  }

  /** Turns whatever the driver threw into an error that is safe to log. */
  static from(error: unknown): DatabaseError {
    if (error instanceof DatabaseError) return error;
    if (!(error instanceof Error)) return new DatabaseError('unknown');
    // an answer of the server has a state; a failure of the network has a number too, which means something else
    const number: unknown = Reflect.get(error, 'errno');
    const code = textOf(error, 'code') ?? (number === statementTimeout ? 'ER_STATEMENT_TIMEOUT' : error.name);
    if (textOf(error, 'sqlState') === undefined || typeof number !== 'number') return new DatabaseError(code);
    const about = namedAtTheEnd[code]?.exec(textOf(error, 'sqlMessage') ?? '')?.[1];
    return new DatabaseError(code, number, about);
  }
}
