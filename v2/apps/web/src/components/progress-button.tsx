import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import AlertTriangle from 'reicon-react/icons/AlertTriangle';
import Check from 'reicon-react/icons/Check';
import { Button } from '../ui/button.tsx';
import { FieldError } from '../ui/field.tsx';
import { Spinner } from '../ui/spinner.tsx';
import { Icon } from './icon.tsx';
import { problemText } from './problem-text.ts';
import { useComponentWording } from './wording.ts';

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
  onClick,
  ...props
}: Omit<ComponentProps<typeof Button>, 'children'> & {
  readonly progress: Progress;
  readonly labels: ProgressLabels;
}) {
  const working = progress === 'working';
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
  return { ...state, run };
}

/** A button for one piece of work. When the work fails, the reason stands below it. */
export function ActionButton({
  action,
  ...props
}: Omit<ComponentProps<typeof ProgressButton>, 'progress' | 'onClick'> & { readonly action: () => Promise<unknown> }) {
  const wording = useComponentWording();
  const { progress, error, run } = useAction(action);
  return (
    <div className="inline-flex flex-col items-start gap-2">
      <ProgressButton {...props} progress={progress} onClick={run} />
      {progress === 'failed' && <FieldError>{problemText(error, wording)}</FieldError>}
    </div>
  );
}
