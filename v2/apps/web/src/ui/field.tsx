import type * as React from 'react';
import Alert from 'reicon-react/icons/AlertCircle';
import { cn } from 'cn';

import { Icon } from '../components/icon.tsx';
import { Label } from './label.tsx';

function Field({
  className,
  orientation = 'vertical',
  ...props
}: React.ComponentProps<'div'> & { orientation?: 'vertical' | 'horizontal' }) {
  return (
    <div
      role="group"
      data-slot="field"
      data-orientation={orientation}
      className={cn(
        'group/field flex w-full gap-2 data-horizontal:items-start data-horizontal:gap-3 data-vertical:flex-col',
        className,
      )}
      {...props}
    />
  );
}

function FieldContent({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="field-content" className={cn('flex min-w-0 flex-1 flex-col', className)} {...props} />;
}

function FieldLabel({ className, ...props }: React.ComponentProps<typeof Label>) {
  return (
    <Label
      data-slot="field-label"
      className={cn('group-data-[disabled=true]/field:text-muted-foreground', className)}
      {...props}
    />
  );
}

/** What is wrong. It is told apart by its icon and its weight, not by a colour. */
function FieldError({ className, children, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      role="alert"
      data-slot="field-error"
      className={cn('flex items-start gap-1 text-sm font-medium', className)}
      {...props}
    >
      <Icon of={Alert} className="-ml-1" />
      <span className="leading-6">{children}</span>
    </div>
  );
}

export { Field, FieldContent, FieldError, FieldLabel };
