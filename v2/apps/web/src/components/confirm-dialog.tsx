import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog.tsx';
import { problemText } from './problem-text.ts';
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
  return (
    <>
      <AlertDialogHeader className="place-items-start text-left">
        <AlertDialogTitle>{question}</AlertDialogTitle>
        <AlertDialogDescription>{effect}</AlertDialogDescription>
        {progress === 'failed' && (
          <p role="alert" className="text-sm text-destructive">
            {problemText(error, wording)}
          </p>
        )}
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel disabled={progress === 'working'}>{wording.cancel}</AlertDialogCancel>
        <ProgressButton
          variant={destructive ? 'destructive' : 'default'}
          progress={progress}
          labels={labels}
          onClick={run}
        />
      </AlertDialogFooter>
    </>
  );
}
