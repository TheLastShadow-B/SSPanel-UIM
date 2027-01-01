import { SignInAgain } from '../components/sign-in-again.tsx';
import { useAccount, useSession } from '../session/context.ts';

/** The window that asks again, for whoever is signed in on this page. */
export default function SignInWindow() {
  const { request, signIn, isRemembered } = useSession();
  const { email } = useAccount();
  return <SignInAgain request={request} account={email} isRemembered={isRemembered()} signIn={signIn} />;
}
