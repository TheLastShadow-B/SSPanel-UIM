import type * as React from 'react';
import { cn } from 'cn';

function Empty({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="empty"
      className={cn(
        'flex w-full min-w-0 flex-1 flex-col items-center justify-center gap-6 px-6 py-16 text-center',
        className,
      )}
      {...props}
    />
  );
}

function EmptyTitle({ className, ...props }: React.ComponentProps<'p'>) {
  return <p data-slot="empty-title" className={cn('max-w-sm text-base text-balance', className)} {...props} />;
}

export { Empty, EmptyTitle };
