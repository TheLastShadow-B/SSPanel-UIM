/** What a check found. */
export interface Report {
  readonly passed: number;
  readonly total: number;
  /** One line for each thing that is wrong, the most useful first. Never put a secret in it. */
  readonly differences: readonly string[];
  /** One short remark for the check's line, such as something that was not looked at. */
  readonly note?: string;
  /** More for the file in v2/.out, such as a tool's whole output. */
  readonly detail?: string;
}

/** The check could not do its work. That is never a pass. */
export interface NotRun {
  readonly notRun: string;
}

/**
 * A check. It registers itself by being the default export of src/checks/<name>/check.ts.
 */
export interface Check {
  /** The same as the name of its folder. */
  readonly name: string;
  /** What is true when it passes, in one sentence. */
  readonly goal: string;
  /** Names of the checks that must pass before this one can run. Empty: it runs at once, next to the others. */
  readonly needs: readonly string[];
  /** It needs several hundred MB or more, so only a few of these run at the same time. */
  readonly heavy?: true;
  /** What `panel check <name> <...>` accepts, if anything. Without arguments the check covers everything. */
  readonly usage?: string;
  run(args: readonly string[]): Promise<Report | NotRun>;
}
