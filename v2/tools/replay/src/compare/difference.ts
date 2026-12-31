/** What is different. `setup` is a state that the new panel cannot be put into. */
export type Part = 'setup' | 'status' | 'header' | 'body' | 'row' | 'exit code';

export interface Difference {
  readonly part: Part;
  /** For a person. The first line says where, the others what each of the panels has there. */
  readonly lines: readonly string[];
}
