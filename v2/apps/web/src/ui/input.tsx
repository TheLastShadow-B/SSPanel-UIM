import type * as React from 'react';
import { Input as InputPrimitive } from '@base-ui/react/input';
import { cn } from 'cn';

/** A field has a fill. One that is wrong has a line in its place, never both. */
const fieldLook =
  'w-full min-w-0 rounded-md bg-muted px-4 text-base text-foreground transition-colors disabled:cursor-not-allowed disabled:text-muted-foreground aria-invalid:bg-transparent aria-invalid:not-focus-visible:outline-1 aria-invalid:not-focus-visible:-outline-offset-1 aria-invalid:not-focus-visible:outline-foreground md:text-sm';

function Input({ className, type, ...props }: React.ComponentProps<'input'>) {
  return <InputPrimitive type={type} data-slot="input" className={cn(fieldLook, 'h-10', className)} {...props} />;
}

export { fieldLook, Input };
