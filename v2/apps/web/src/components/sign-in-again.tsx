import { useSyncExternalStore } from 'react';
import { Modal } from './modal.tsx';
import { SignInForm, type SignIn } from './sign-in-form.tsx';
import type { SignInRequest } from './sign-in-request.ts';
import { useComponentWording } from './wording.ts';

/**
 * Asks for the password on top of the page, which stays as it is with everything typed into it. The account is fixed:
 * work that one person began is never sent in the name of another.
 */
export function SignInAgain({
  request,
  account,
  isRemembered,
  signIn,
}: {
  readonly request: SignInRequest;
  readonly account: string;
  /** Whether "remember this device" is chosen when the window opens. */
  readonly isRemembered: boolean;
  /** It must not go through the client that asks here, or a wrong password would ask again. */
  readonly signIn: SignIn;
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
    >
      <SignInForm account={account} isRemembered={isRemembered} signIn={signIn} />
    </Modal>
  );
}
