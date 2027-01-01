import type { RefObject } from 'react';
import { failedWith } from '../api/problem.ts';
import { Button } from '../ui/button.tsx';
import { FieldError } from '../ui/field.tsx';
import { problemText } from './problem-text.ts';
import { useComponentWording } from './wording.ts';

/** The button that sends the form around this one. */
const sender = (button: HTMLButtonElement): HTMLButtonElement | undefined =>
  [...(button.form?.querySelectorAll<HTMLButtonElement>('button[type="submit"]') ?? [])].at(-1);

/**
 * What went wrong, next to what it is about. When the session has ended, a button stands with it that tries the same
 * again, and so asks to sign in: somebody has closed the window that did. That button goes with the message, so the
 * keyboard moves to the one that stays and does the same, and is there again after the window.
 */
export function ProblemMessage({
  error,
  text,
  again,
}: {
  readonly error: unknown;
  /** Instead of the words for this error. */
  readonly text?: string | undefined;
  /** What was tried: the form around this, or something else, and the button that began it. */
  readonly again: 'submit' | { readonly run: () => void; readonly from: RefObject<HTMLButtonElement | null> };
}) {
  const wording = useComponentWording();
  if (!failedWith(error, 'not_signed_in')) return <FieldError>{text ?? problemText(error, wording)}</FieldError>;
  return (
    <FieldError>
      {wording.signIn.over}
      <Button
        variant="link"
        className="-my-2 h-10 px-2"
        type={again === 'submit' ? again : 'button'}
        onClick={({ currentTarget }) => {
          if (again === 'submit') sender(currentTarget)?.focus();
          else {
            again.from.current?.focus();
            again.run();
          }
        }}
      >
        {wording.signIn.again}
      </Button>
    </FieldError>
  );
}
