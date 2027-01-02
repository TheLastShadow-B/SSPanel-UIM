import type { Wording } from '../../wording/index.ts';
import type { Node } from '../condition.ts';
import type { Connectivity, WholeNode } from './answers.ts';
import type { Question } from './questions.ts';

/** The names of the parts, as they stand in the address. */
export type PartName = keyof Wording['nodes']['parts'];

/** What a part of an open node gets. It asks for nothing itself: see `questions.ts`, and `Answer` for what to show. */
export interface PartProps {
  /** As the list has it. What changes all the time is taken from here, so that the two never say different things. */
  readonly node: Node;
  /** Everything about it, its settings among it. */
  readonly whole: Question<WholeNode>;
  /** How it reached the carriers in the last 24 hours. It is asked for only while a part is open that shows it. */
  readonly connectivity: Question<Connectivity>;
  /** Goes to another part. */
  readonly show: (part: PartName) => void;
}

/** The questions about this node alone. */
export type QuestionName = 'whole' | 'connectivity';
