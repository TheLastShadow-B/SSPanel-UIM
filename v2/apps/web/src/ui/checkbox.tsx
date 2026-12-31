import { Checkbox as CheckboxPrimitive } from '@base-ui/react/checkbox';
import { cn } from 'cn';
import Check from 'reicon-react/icons/Check';
import Minus from 'reicon-react/icons/Minus';

import { Icon } from '../components/icon.tsx';

function Checkbox({ className, indeterminate = false, ...props }: CheckboxPrimitive.Root.Props) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      indeterminate={indeterminate}
      className={cn(
        // a line drawn inside the box, so that the box is as large as the frame of an icon
        'relative flex size-6 shrink-0 items-center justify-center rounded-sm transition-colors not-focus-visible:outline-1 not-focus-visible:-outline-offset-1 not-focus-visible:outline-outline after:absolute after:-inset-2 disabled:bg-muted aria-invalid:not-focus-visible:outline-2 aria-invalid:not-focus-visible:-outline-offset-2 aria-invalid:not-focus-visible:outline-foreground data-checked:bg-primary data-checked:text-primary-foreground data-checked:not-focus-visible:outline-0 data-indeterminate:bg-primary data-indeterminate:text-primary-foreground data-indeterminate:not-focus-visible:outline-0',
        className,
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator data-slot="checkbox-indicator" className="flex">
        <Icon of={indeterminate ? Minus : Check} />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}

export { Checkbox };
