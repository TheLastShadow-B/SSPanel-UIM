import { cn } from 'cn';
import AlertCircle from 'reicon-react/icons/AlertCircle';
import AlertTriangle from 'reicon-react/icons/AlertTriangle';
import Check from 'reicon-react/icons/Check';
import Clock from 'reicon-react/icons/Clock';
import EyeOff from 'reicon-react/icons/EyeOff';
import Hourglass from 'reicon-react/icons/Hourglass';
import Minus from 'reicon-react/icons/Minus';
import { Icon, type Glyph } from './icon.tsx';

/**
 * The states of anything that is watched. The shape and the weight are the same everywhere; the word is not. "trouble" is
 * a fault of something that still works, "waiting" will soon be known, and "hidden" is meant to be so.
 */
export type State = 'normal' | 'slow' | 'trouble' | 'down' | 'waiting' | 'hidden' | 'unknown';

const looks: Record<State, { readonly glyph: Glyph; readonly look: string }> = {
  normal: { glyph: Check, look: 'text-muted-foreground' },
  slow: { glyph: Clock, look: 'font-medium text-foreground' },
  trouble: { glyph: AlertCircle, look: 'font-medium text-foreground' },
  down: { glyph: AlertTriangle, look: 'font-bold text-offline' },
  waiting: { glyph: Hourglass, look: 'text-muted-foreground' },
  hidden: { glyph: EyeOff, look: 'text-muted-foreground' },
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
