export interface Tried {
  readonly route: string;
  readonly status: string;
  /** Where the answer did not match its description. */
  readonly wrong: readonly string[];
}

/** Compares the answers that routes describe with those that the tests got. */
export function judgeAnswers(
  routes: readonly { readonly name: string; readonly answers: readonly string[] }[],
  tried: readonly Tried[],
): { readonly passed: number; readonly total: number; readonly differences: readonly string[] } {
  let passed = 0;
  let total = 0;
  const differences: string[] = [];
  for (const { name, answers } of routes) {
    for (const status of answers) {
      total++;
      const own = tried.filter((one) => one.route === name && one.status === status);
      const wrong = new Set(own.flatMap((one) => one.wrong));
      if (own.length === 0) differences.push(`${name} no test gets its answer ${status}`);
      else if (wrong.size > 0) differences.push(`${name} answers ${status} with ${[...wrong].join('; ')}`);
      else passed++;
    }
  }
  return { passed, total, differences };
}
