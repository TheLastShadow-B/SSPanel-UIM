import type * as React from 'react';
import { cn } from 'cn';

import { fieldLook } from './input.tsx';

function Textarea({ className, ...props }: React.ComponentProps<'textarea'>) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(fieldLook, 'flex field-sizing-content min-h-24 resize-none py-3', className)}
      {...props}
    />
  );
}

export { Textarea };
