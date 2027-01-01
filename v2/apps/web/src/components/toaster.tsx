import CheckCircle from 'reicon-react/icons/CheckCircle';
import AlertTriangle from 'reicon-react/icons/AlertTriangle';
import { toast, Toaster as Sonner } from 'sonner';
import { failedWith } from '../api/problem.ts';
import { Icon } from './icon.tsx';
import { problemText } from './problem-text.ts';
import { useComponentWording } from './wording.ts';

/** Where short messages appear. Each app has one, at its root. At the top, where nothing else is at work. */
export function Toaster() {
  const wording = useComponentWording();
  return (
    <Sonner
      position="top-center"
      // side by side, not one behind the other: "undo" must stay within reach
      expand
      gap={12}
      containerAriaLabel={wording.notifications}
      icons={{ success: <Icon of={CheckCircle} />, error: <Icon of={AlertTriangle} /> }}
      toastOptions={{ unstyled: true, classNames: toastClasses }}
    />
  );
}

const toastClasses = {
  // below 601 px Sonner sets the width itself
  toast:
    'flex items-center gap-2 rounded-lg bg-popover px-4 py-2 text-sm text-foreground shadow-float min-[601px]:w-full',
  content: 'min-w-0 flex-1 py-2',
  actionButton:
    '-mr-3 min-h-10 shrink-0 rounded-sm px-3 font-medium text-primary hover:bg-muted pointer-coarse:min-h-11',
  error: 'font-medium',
};

export interface Messages {
  /** Something happened where the person cannot see it. */
  readonly tell: (text: string) => void;
  /** Something did not happen, and its own page is gone. However often it is said at a time, it is there once. */
  readonly warn: (text: string) => void;
  /**
   * `what` did not work, for a failure that does not explain itself. `again` tries the same again: when the session has
   * ended, a button does that, and it asks to sign in.
   */
  readonly fail: (error: unknown, what?: string, again?: () => void) => void;
  /**
   * A small change that is done at once and can be taken back. When taking it back fails, that is said too.
   */
  readonly undoable: (text: string, undo: () => Promise<unknown>) => void;
}

/** Short messages, only for a result that cannot be seen on the page itself. */
export function useMessages(): Messages {
  const wording = useComponentWording();
  const fail = (error: unknown, what?: string, again?: () => void): void => {
    // somebody has left the page of it; when a change was given up for that, the app says so itself
    if (error instanceof DOMException && error.name === 'AbortError') return;
    const isOver = again !== undefined && failedWith(error, 'not_signed_in');
    const why = isOver ? wording.signIn.over : problemText(error, wording);
    toast.error(what === undefined ? why : wording.failed(what) + why, {
      duration: 8000,
      ...(isOver && { action: { label: wording.signIn.again, onClick: again } }),
    });
  };
  return {
    fail,
    tell: (text) => {
      toast.success(text);
    },
    warn: (text) => {
      toast.error(text, { id: text, duration: 8000 });
    },
    undoable: (text, undo) => {
      const takeBack = (): void => {
        undo().then(
          () => {
            toast.success(wording.undone);
          },
          (error: unknown) => {
            fail(error, undefined, takeBack);
          },
        );
      };
      toast(text, { duration: 8000, action: { label: wording.undo, onClick: takeBack } });
    },
  };
}
