import { useRef } from 'react';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog.tsx';
import { ProblemMessage } from './problem-message.tsx';
import { ProgressButton, useAction, type ProgressLabels } from './progress-button.tsx';
import { useComponentWording } from './wording.ts';

/**
 * Asks before something that cuts people off, spends money or cannot be undone. The question names the thing, the
 * effect says exactly what will happen, and the button says what it does; "OK" or "Are you sure?" never do.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  question,
  effect,
  labels,
  destructive = false,
  action,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly question: string;
  readonly effect: string;
  readonly labels: ProgressLabels;
  readonly destructive?: boolean;
  readonly action: () => Promise<unknown>;
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <Question
          question={question}
          effect={effect}
          labels={labels}
          destructive={destructive}
          action={async () => {
            await action();
            onOpenChange(false);
          }}
        />
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Lives only while the question is open, so an old failure is gone when it opens again. */
function Question({
  question,
  effect,
  labels,
  destructive,
  action,
}: {
  readonly question: string;
  readonly effect: string;
  readonly labels: ProgressLabels;
  readonly destructive: boolean;
  readonly action: () => Promise<unknown>;
}) {
  const wording = useComponentWording();
  const { progress, error, run } = useAction(action);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <>
      <AlertDialogHeader>
        <AlertDialogTitle>{question}</AlertDialogTitle>
        <AlertDialogDescription>{effect}</AlertDialogDescription>
        {progress === 'failed' && <ProblemMessage error={error} again={{ run, from: button }} />}
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel disabled={progress === 'working'}>{wording.cancel}</AlertDialogCancel>
        <ProgressButton
          ref={button}
          variant={destructive ? 'strong' : 'default'}
          progress={progress}
          labels={labels}
          onClick={run}
        />
      </AlertDialogFooter>
    </>
  );
}
