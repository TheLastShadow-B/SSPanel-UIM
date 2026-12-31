import { useState, useSyncExternalStore } from 'react';
import { ApiProblem } from '../api/problem.ts';
import { TextField } from './fields.tsx';
import { Modal } from './modal.tsx';
import { problemText } from './problem-text.ts';
import { ProgressButton, useAction } from './progress-button.tsx';
import type { SignInRequest } from './sign-in-request.ts';
import { useComponentWording } from './wording.ts';

/**
 * Asks for the password on top of the page, which stays as it is with everything typed into it. The account is fixed:
 * work that one person began is never sent in the name of another.
 */
export function SignInAgain({
  request,
  account,
  signIn,
}: {
  readonly request: SignInRequest;
  readonly account: string;
  /** Sends the password. It must not go through the client that asks here, or a wrong one would ask again. */
  readonly signIn: (password: string) => Promise<unknown>;
}) {
  const wording = useComponentWording();
  const open = useSyncExternalStore(request.subscribe, request.isOpen);
  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!next) request.answer(false);
      }}
      title={wording.signIn.title}
      description={wording.signIn.help}
    >
      <SignInForm
        account={account}
        signIn={async (password) => {
          await signIn(password);
          request.answer(true);
        }}
      />
    </Modal>
  );
}

function SignInForm({
  account,
  signIn,
}: {
  readonly account: string;
  readonly signIn: (password: string) => Promise<unknown>;
}) {
  const wording = useComponentWording();
  const [password, setPassword] = useState('');
  const { progress, error, run } = useAction(() => signIn(password));
  const refused = error instanceof ApiProblem && (error.status === 401 || error.status === 422);
  const reason = refused ? wording.signIn.refused : problemText(error, wording);
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        // a window can open over a form of the page; that one must not be sent by this
        event.stopPropagation();
        run();
      }}
    >
      <TextField
        label={wording.signIn.account}
        value={account}
        onValueChange={() => undefined}
        readOnly
        autoComplete="username"
      />
      <TextField
        label={wording.signIn.password}
        type="password"
        autoComplete="current-password"
        value={password}
        onValueChange={setPassword}
        error={progress === 'failed' ? reason : undefined}
      />
      <ProgressButton
        type="submit"
        progress={progress}
        labels={{
          idle: wording.signIn.submit,
          working: wording.loading,
          done: wording.signIn.done,
          failed: wording.signIn.submit,
        }}
      />
    </form>
  );
}
