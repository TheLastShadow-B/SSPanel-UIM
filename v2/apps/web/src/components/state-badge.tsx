import { cn } from 'cn';

/** The four states of anything that is watched. The colour is the same everywhere; the word says what it means here. */
export type State = 'normal' | 'slow' | 'down' | 'unknown';

const dots: Record<State, string> = {
  normal: 'bg-normal',
  slow: 'bg-slow',
  down: 'bg-down',
  unknown: 'bg-unknown',
};

const words: Record<State, string> = {
  normal: 'text-foreground',
  slow: 'font-medium text-slow',
  down: 'font-medium text-down',
  unknown: 'text-muted-foreground',
};

/** A state as a colour and a word. The word is required: many people cannot tell the colours apart. */
export function StateBadge({
  state,
  word,
  className,
}: {
  readonly state: State;
  readonly word: string;
  readonly className?: string;
}) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-sm whitespace-nowrap', words[state], className)}>
      <span aria-hidden className={cn('size-2 shrink-0 rounded-full', dots[state])} />
      {word}
    </span>
  );
}
