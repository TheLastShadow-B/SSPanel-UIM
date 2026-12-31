import { cn } from 'cn';
import type { IconComponent } from 'reicon-react/createIcon';

/** An icon of Reicon, imported by itself: `import Home from 'reicon-react/icons/Home'`. */
export type Glyph = IconComponent;

const size = 18;
/** Reicon draws on a grid of 24, so a stroke has to be thicker there to be 1.5 px at the size it is shown. */
const stroke = (1.5 * 24) / size;

/** An icon as Design.md wants every one: 18 px, a stroke of 1.5 px, in a clear frame of 24 px. It is decoration. */
export function Icon({ of: Shape, className }: { readonly of: Glyph; readonly className?: string }) {
  return (
    <span
      aria-hidden
      data-slot="icon"
      className={cn('pointer-events-none inline-flex size-6 shrink-0 items-center justify-center', className)}
    >
      <Shape size={size} strokeWidth={stroke} />
    </span>
  );
}
