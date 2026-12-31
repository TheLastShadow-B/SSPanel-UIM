/** Something that is wrong and that one line cannot say. The lines after the first are set in. */
export interface Problem {
  readonly lines: readonly string[];
  /** Stands in the file in v2/.out in place of the lines above, when there is more to say than fits on a screen. */
  readonly full?: readonly string[];
}

/** What a check found. */
export interface Report {
  readonly passed: number;
  readonly total: number;
  /** Everything that is wrong, the most useful first, in one line each where possible. Never put a secret in it. */
  readonly differences: readonly (string | Problem)[];
  /** Printed above the differences in place of the check's goal, when its arguments made it look at something else. */
  readonly heading?: string;
  /** Lines that are printed above the differences, such as counts for each part. Keep them few: all of it has to fit into 40 lines. */
  readonly counts?: readonly string[];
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
