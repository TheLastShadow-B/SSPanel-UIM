import { CatchBoundary } from '@tanstack/react-router';
import { lazy, Suspense, use, type ReactNode } from 'react';
import { problemText } from '../components/problem-text.ts';
import { ProgressButton, useAction } from '../components/progress-button.tsx';
import { useComponentWording } from '../components/wording.ts';
import { useSession, useSessionState } from '../session/context.ts';
import type { Account } from '../session/session.ts';
import { buttonVariants } from '../ui/button.tsx';
import { FieldError } from '../ui/field.tsx';
import { Spinner } from '../ui/spinner.tsx';
import type { ShellWording } from '../wording/create.ts';
import { Alone } from './alone.tsx';

// whoever is signed in already does not load it
const SignInScreen = lazy(() => import('./sign-in-screen.tsx'));

/** The address of the other app, and what it is called. */
export interface OtherApp {
  readonly href: string;
  readonly label: string;
}

/**
 * Lets nobody see a page before it is certain who they are and that they may. Until then, and otherwise, something else
 * stands in its place, at the same address. This is only what one sees: the server refuses by itself.
 */
export function Gate({
  wording,
  onlyOperators,
  children,
}: {
  readonly wording: ShellWording;
  /** Where somebody belongs who is no operator. Without it this app is for everybody. */
  readonly onlyOperators?: OtherApp | undefined;
  readonly children: ReactNode;
}) {
  const state = useSessionState();
  const session = useSession();
  switch (state.kind) {
    case 'failed':
      return <Failed error={state.error} tryAgain={session.tryAgain} />;
    case 'asking':
    case 'nobody':
      return (
        <CatchBoundary getResetKey={() => 0} errorComponent={({ error }) => <Failed error={error} tryAgain={reload} />}>
          {/* one wait for both, the answer and then the code of the screen, so that it is said once */}
          <Suspense fallback={<Waiting />}>{state.kind === 'asking' ? <NotYet /> : <SignInScreen />}</Suspense>
        </CatchBoundary>
      );
    case 'somebody': {
      const { account } = state.session;
      if (account.banned) return <Banned account={account} wording={wording} signOut={session.signOut} />;
      if (onlyOperators && !account.operator) return <Elsewhere wording={wording} app={onlyOperators} />;
      return children;
    }
  }
}

/** The code of the screen can be gone after an update of the panel; loading everything again finds the new one. */
const reload = (): Promise<void> => {
  window.location.reload();
  return Promise.resolve();
};

const never = new Promise<never>(() => undefined);

/** Something that is never there: as long as it is asked for, one waits. */
const NotYet = (): ReactNode => use(never);

/** Usually it takes a moment, and then nothing needs to be shown. */
function Waiting() {
  const { loading } = useComponentWording();
  return (
    <div
      role="status"
      className="flex min-h-dvh items-center justify-center text-muted-foreground duration-300 animate-in fade-in-0 fill-mode-backwards delay-500"
    >
      <Spinner />
      <span className="sr-only">{loading}</span>
    </div>
  );
}

function Failed({ error, tryAgain }: { readonly error: unknown; readonly tryAgain: () => Promise<void> }) {
  const wording = useComponentWording();
  const { progress, run } = useAction(tryAgain);
  return (
    <Alone>
      <p role="alert">{problemText(error, wording)}</p>
      <ProgressButton
        size="lg"
        progress={progress === 'working' ? 'working' : 'idle'}
        labels={{ idle: wording.retry, working: wording.loading, done: wording.retry, failed: wording.retry }}
        onClick={run}
      />
    </Alone>
  );
}

function Banned({
  account,
  wording,
  signOut,
}: {
  readonly account: Account;
  readonly wording: ShellWording;
  readonly signOut: () => Promise<void>;
}) {
  const words = useComponentWording();
  const { progress, error, run } = useAction(signOut);
  return (
    <Alone>
      <div className="flex flex-col gap-2">
        <p>{words.problems.banned}</p>
        {account.banned_reason !== null && (
          <p className="wrap-anywhere whitespace-pre-wrap text-muted-foreground">
            {wording.banReason(account.banned_reason)}
          </p>
        )}
      </div>
      <div className="flex flex-col gap-2">
        <ProgressButton
          size="lg"
          progress={progress === 'working' ? 'working' : 'idle'}
          labels={{
            idle: wording.signOut,
            working: wording.signingOut,
            done: wording.signOut,
            failed: wording.signOut,
          }}
          onClick={run}
        />
        {progress === 'failed' && <FieldError>{problemText(error, words)}</FieldError>}
      </div>
    </Alone>
  );
}

function Elsewhere({ wording, app }: { readonly wording: ShellWording; readonly app: OtherApp }) {
  return (
    <Alone>
      <p>{wording.onlyOperators}</p>
      <a href={app.href} className={buttonVariants({ size: 'lg' })}>
        {wording.goTo(app.label)}
      </a>
    </Alone>
  );
}
