import { cn } from 'cn';
import AlertTriangle from 'reicon-react/icons/AlertTriangle';
import Check from 'reicon-react/icons/Check';
import Clock from 'reicon-react/icons/Clock';
import Minus from 'reicon-react/icons/Minus';
import { Icon, type Glyph } from './icon.tsx';

/** The four states of anything that is watched. The shape and the weight are the same everywhere; the word is not. */
export type State = 'normal' | 'slow' | 'down' | 'unknown';

const looks: Record<State, { readonly glyph: Glyph; readonly look: string }> = {
  normal: { glyph: Check, look: 'text-muted-foreground' },
  slow: { glyph: Clock, look: 'font-medium text-foreground' },
  down: { glyph: AlertTriangle, look: 'font-bold text-offline' },
  unknown: { glyph: Minus, look: 'text-muted-foreground' },
};

/**
 * A state as a word, an icon and a weight: what needs attention is darker and heavier than what does not. Only what is
 * down has a colour, red, and nothing else in the panel is red. The word and the icon say it without the colour too.
 */
export function StateBadge({
  state,
  word,
  className,
}: {
  readonly state: State;
  readonly word: string;
  readonly className?: string;
}) {
  const { glyph, look } = looks[state];
  return (
    <span
      data-slot="state"
      data-look={state}
      className={cn('-ml-1 flex w-fit items-center gap-1 whitespace-nowrap', look, className)}
    >
      <Icon of={glyph} />
      {word}
    </span>
  );
}
