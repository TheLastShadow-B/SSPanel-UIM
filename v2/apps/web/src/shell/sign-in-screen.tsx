import { SignInForm } from '../components/sign-in-form.tsx';
import { useComponentWording } from '../components/wording.ts';
import { useSession } from '../session/context.ts';
import { Alone } from './alone.tsx';

/**
 * Stands in place of a page while nobody is signed in. A captcha goes into the form, as its child. Other ways to sign
 * in, "forgot password" and "register" go below it, each once it works.
 */
export default function SignInScreen() {
  const { signIn } = useSession();
  const wording = useComponentWording();
  return (
    <Alone title={wording.signIn.submit}>
      <SignInForm signIn={signIn} size="lg" />
    </Alone>
  );
}
