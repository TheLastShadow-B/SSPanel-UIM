import { CircleCheckIcon, OctagonXIcon } from 'lucide-react';
import { toast, Toaster as Sonner } from 'sonner';
import { useMedia } from './use-media.ts';
import { problemText } from './problem-text.ts';
import { useComponentWording } from './wording.ts';

/** Where short messages appear. Each app has one, at its root. */
export function Toaster() {
  const wording = useComponentWording();
  const phone = !useMedia('(width >= 48rem)');
  return (
    <Sonner
      position={phone ? 'top-center' : 'bottom-right'}
      // side by side, not one behind the other: "undo" must stay within reach
      expand
      containerAriaLabel={wording.notifications}
      icons={{
        success: <CircleCheckIcon aria-hidden className="size-4" />,
        error: <OctagonXIcon aria-hidden className="size-4" />,
      }}
      toastOptions={{ unstyled: true, classNames: toastClasses }}
    />
  );
}

const toastClasses = {
  toast:
    'flex w-full items-center gap-2.5 rounded-lg border bg-popover px-3.5 py-3 text-sm text-popover-foreground shadow-md sm:w-90',
  content: 'min-w-0 flex-1',
  actionButton:
    'min-h-8 shrink-0 rounded-md px-2 font-medium underline underline-offset-4 outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 pointer-coarse:min-h-11',
  error: '[&_[data-icon]]:text-down',
};

export interface Messages {
  /** Something happened where the person cannot see it. */
  readonly tell: (text: string) => void;
  readonly fail: (error: unknown) => void;
  /**
   * A small change that is done at once and can be taken back. When taking it back fails, that is said too.
   */
  readonly undoable: (text: string, undo: () => Promise<unknown>) => void;
}

/** Short messages, only for a result that cannot be seen on the page itself. */
export function useMessages(): Messages {
  const wording = useComponentWording();
  const fail = (error: unknown): void => {
    toast.error(problemText(error, wording), { duration: 8000 });
  };
  return {
    fail,
    tell: (text) => {
      toast.success(text);
    },
    undoable: (text, undo) => {
      toast(text, {
        duration: 8000,
        action: {
          label: wording.undo,
          onClick: () => {
            undo().then(() => {
              toast.success(wording.undone);
            }, fail);
          },
        },
      });
    },
  };
}
