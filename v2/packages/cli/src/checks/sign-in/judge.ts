/** What came out when passwords were tried against one stored hash, in the order in which they stand in the file. */
export interface Tried {
  readonly right: readonly string[];
  readonly wrong: readonly string[];
}

/** One hash of hashes.txt, without what is secret in it. */
export interface Hash {
  readonly form: string;
  readonly name: string;
  readonly right: number;
  readonly wrong: number;
}

export interface Judged {
  readonly passed: number;
  readonly total: number;
  readonly differences: readonly string[];
}

/** Counts the passwords that got the answer that PHP gives. One that was not tried is a difference. */
export function judgePasswords(hashes: readonly Hash[], tried: readonly Tried[], which: 'right' | 'wrong'): Judged {
  let passed = 0;
  let total = 0;
  const differences: string[] = [];
  hashes.forEach((hash, index) => {
    for (let i = 0; i < hash[which]; i++) {
      total++;
      const result = tried[index]?.[which][i] ?? 'not tried';
      if (result === which) passed++;
      else differences.push(`${hash.form}, password "${hash.name}": the ${which} password ${i + 1} is ${result}`);
    }
  });
  return { passed, total, differences };
}

export interface Case {
  readonly name: string;
  readonly passed: boolean;
  /** The first line of what went wrong. */
  readonly reason?: string;
}

/** Counts the cases, those that must be there and those that ran. One that must be there and did not run has failed. */
export function judgeCases(required: readonly string[], ran: readonly Case[]): Judged {
  const names = new Set(ran.map(({ name }) => name));
  const missing = required.filter((name) => !names.has(name));
  const failed = ran.filter(({ passed }) => !passed);
  return {
    passed: ran.length - failed.length,
    total: ran.length + missing.length,
    differences: [
      ...failed.map(({ name, reason }) => `case "${name}": ${reason ?? 'it failed'}`),
      ...missing.map((name) => `case "${name}" did not run`),
    ],
  };
}
