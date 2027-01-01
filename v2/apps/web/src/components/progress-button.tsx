import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import AlertTriangle from 'reicon-react/icons/AlertTriangle';
import Check from 'reicon-react/icons/Check';
import { Button } from '../ui/button.tsx';
import { Spinner } from '../ui/spinner.tsx';
import { Icon } from './icon.tsx';
import { ProblemMessage } from './problem-message.tsx';

export type Progress = 'idle' | 'working' | 'done' | 'failed';

/** What a button says while it works and afterwards. */
export interface ProgressLabels {
  readonly idle: string;
  readonly working: string;
  readonly done: string;
  readonly failed: string;
}

const icons: Record<Progress, ReactNode> = {
  idle: null,
  working: <Spinner />,
  done: <Icon of={Check} />,
  failed: <Icon of={AlertTriangle} />,
};

/**
 * A button that shows progress and then the result in its own place. While it works it stays in the tab order, so the
 * keyboard's place on the page is not lost, but does nothing.
 */
export function ProgressButton({
  progress,
  labels,
  takesMore = false,
  onClick,
  ...props
}: Omit<ComponentProps<typeof Button>, 'children'> & {
  readonly progress: Progress;
  readonly labels: ProgressLabels;
  /** What it sends was changed since, so a press means something while it works as well. */
  readonly takesMore?: boolean;
}) {
  const working = progress === 'working' && !takesMore;
  return (
    <Button
      {...props}
      aria-disabled={working || undefined}
      onClick={(event) => {
        if (working) event.preventDefault();
        else onClick?.(event);
      }}
    >
      {icons[progress]}
      <span aria-live="polite">{labels[progress]}</span>
    </Button>
  );
}

/** Runs a piece of work once at a time and says how it stands. The good result is shown for a moment. */
export function useAction(work: () => Promise<unknown>): {
  readonly progress: Progress;
  readonly error: unknown;
  readonly run: () => void;
  /** Takes back how it ended, once nobody needs to see that any more. */
  readonly forget: () => void;
} {
  const [state, setState] = useState<{ progress: Progress; error: unknown }>({ progress: 'idle', error: null });
  const busy = useRef(false);

  useEffect(() => {
    if (state.progress !== 'done') return;
    const timer = setTimeout(() => {
      setState({ progress: 'idle', error: null });
    }, 2500);
    return () => {
      clearTimeout(timer);
    };
  }, [state]);

  const run = (): void => {
    if (busy.current) return;
    busy.current = true;
    setState({ progress: 'working', error: null });
    work()
      .then(
        () => {
          setState({ progress: 'done', error: null });
        },
        (error: unknown) => {
          setState({ progress: 'failed', error });
        },
      )
      .finally(() => {
        busy.current = false;
      });
  };
  const forget = (): void => {
    if (!busy.current) setState({ progress: 'idle', error: null });
  };
  return { ...state, run, forget };
}

/** A button for one piece of work. When the work fails, the reason stands below it. */
export function ActionButton({
  action,
  ...props
}: Omit<ComponentProps<typeof ProgressButton>, 'progress' | 'onClick' | 'ref'> & {
  readonly action: () => Promise<unknown>;
}) {
  const { progress, error, run } = useAction(action);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <div className="inline-flex flex-col items-start gap-2">
      <ProgressButton {...props} ref={button} progress={progress} onClick={run} />
      {progress === 'failed' && <ProblemMessage error={error} again={{ run, from: button }} />}
    </div>
  );
}
