import { Button as ButtonPrimitive } from '@base-ui/react/button';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from 'cn';

/**
 * - default: the main action of a page. There is one in a view, and it is the only one in colour.
 * - secondary: everything else that stands by itself.
 * - strong: the answer to a question that takes something away. In grey like the rest; its words do the work.
 * - ghost: among other controls, such as in a row of tools.
 */
const buttonVariants = cva(
  'inline-flex shrink-0 items-center justify-center gap-1 rounded-md font-medium whitespace-nowrap transition-colors select-none disabled:pointer-events-none disabled:bg-muted disabled:text-muted-foreground',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground hover:bg-primary/90',
        secondary: 'bg-muted text-foreground hover:bg-muted-strong aria-expanded:bg-muted-strong',
        strong: 'bg-foreground text-primary-foreground hover:bg-foreground/90',
        ghost: 'text-foreground hover:bg-muted aria-expanded:bg-muted',
        link: 'text-primary underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-10 px-5 text-sm has-[>[data-slot=icon]:first-child]:pl-4',
        lg: 'h-12 px-6 text-base has-[>[data-slot=icon]:first-child]:pl-5',
        icon: 'size-10',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

function Button({
  className,
  variant = 'default',
  size = 'default',
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return <ButtonPrimitive data-slot="button" className={cn(buttonVariants({ variant, size, className }))} {...props} />;
}

export { Button, buttonVariants };
