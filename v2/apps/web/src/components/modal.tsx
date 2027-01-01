import type { ComponentProps, ReactNode } from 'react';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog.tsx';
import { useComponentWording } from './wording.ts';

/** A window over the page, for one short task. Longer work belongs in a SidePanel. */
export function Modal({
  open,
  onOpenChange,
  title,
  initialFocus,
  finalFocus,
  children,
  footer,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly title: string;
  /**
   * Where the keyboard goes when it opens, if not to the first thing in it. Never with "autoFocus" inside: the window
   * would not know any more where the keyboard was, and could not bring it back.
   */
  readonly initialFocus?: ComponentProps<typeof DialogContent>['initialFocus'];
  /** Where it goes afterwards, if not back to where it was. */
  readonly finalFocus?: ComponentProps<typeof DialogContent>['finalFocus'];
  readonly children?: ReactNode;
  readonly footer?: ReactNode;
}) {
  const wording = useComponentWording();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={wording.close} initialFocus={initialFocus} finalFocus={finalFocus}>
        <DialogHeader className="pr-10">
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        {children}
        {footer !== undefined && <DialogFooter>{footer}</DialogFooter>}
      </DialogContent>
    </Dialog>
  );
}
