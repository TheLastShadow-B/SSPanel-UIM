import type { NewSession } from '@panel/contract';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { failedWith } from '../api/problem.ts';
import { FieldError } from '../ui/field.tsx';
import { CheckboxField, TextField } from './fields.tsx';
import { PasswordField } from './password-field.tsx';
import { problemText } from './problem-text.ts';
import { ProgressButton } from './progress-button.tsx';
import { useComponentWording, type ComponentWording } from './wording.ts';

/** Sends what was typed. `gone`: the person has left. `stop`: they changed something, so nothing is sent by itself. */
export type SignIn = (
  given: NewSession,
  signals: { readonly gone: AbortSignal; readonly stop: AbortSignal },
) => Promise<void>;

/** What is wrong, each next to what it is about. */
interface Faults {
  readonly email?: string | undefined;
  readonly password?: string | undefined;
  /** Not about one field: it stands at the button. */
  readonly whole?: string;
}

function faultsOf(error: unknown, wording: ComponentWording): Faults {
  const text = problemText(error, wording);
  if (failedWith(error, 'wrong_email_or_password')) return { password: text };
  if (failedWith(error, 'validation_failed') && error.fields.has('email')) return { email: error.fields.get('email') };
  return { whole: text };
}

/** The keyboard on a phone covers half of the page, so it comes only when somebody asks for it. */
const hasPointer = (): boolean => matchMedia('(pointer: fine)').matches;

/**
 * Email address and password. The screen and the window that asks again are both this form, so they wait and speak alike.
 * The password is nowhere but in this form, and is gone with it.
 */
export function SignInForm({
  account,
  isRemembered = false,
  signIn,
  size,
  children,
}: {
  /** Only this account may sign in. Without it somebody types their own. */
  readonly account?: string;
  readonly isRemembered?: boolean;
  readonly signIn: SignIn;
  readonly size?: 'lg';
  /** What else has to be done before the button is pressed, such as a captcha. */
  readonly children?: ReactNode;
}) {
  const wording = useComponentWording();
  const words = wording.signIn;
  const [email, setEmail] = useState(account ?? '');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(isRemembered);
  const [faults, setFaults] = useState<Faults>({});
  const [working, setWorking] = useState(false);
  const emailField = useRef<HTMLInputElement>(null);
  const passwordField = useRef<HTMLInputElement>(null);
  /** The try that is under way. There is one at most, however often the button is pressed. */
  const underWay = useRef<{ readonly gone: AbortController; readonly stop: AbortController } | null>(null);

  useEffect(
    () => () => {
      underWay.current?.gone.abort();
    },
    [],
  );
  useEffect(() => {
    if (faults.email !== undefined) emailField.current?.focus();
    else if (faults.password !== undefined) {
      passwordField.current?.focus();
      passwordField.current?.select();
    }
  }, [faults]);

  const changed = (): void => {
    setFaults({});
    underWay.current?.stop.abort();
  };

  const send = (given: NewSession): void => {
    if (underWay.current) return;
    if (given.email.trim() === '' || given.password === '') {
      setFaults({
        email: given.email.trim() === '' ? words.noEmail : undefined,
        password: given.password === '' ? words.noPassword : undefined,
      });
      return;
    }
    const own = { gone: new AbortController(), stop: new AbortController() };
    underWay.current = own;
    setFaults({});
    setWorking(true);
    signIn(given, { gone: own.gone.signal, stop: own.stop.signal })
      .catch((error: unknown) => {
        // an answer about something that is no longer there helps nobody
        if (!own.gone.signal.aborted && !own.stop.signal.aborted) setFaults(faultsOf(error, wording));
      })
      .finally(() => {
        underWay.current = null;
        setWorking(false);
      });
  };

  return (
    <form
      // it is always sent by the code below; should that ever fail, the password must not get into an address
      method="post"
      noValidate
      className="flex flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        // a window can open over a form of the page; that one must not be sent by this
        event.stopPropagation();
        // the browser may have filled in a field without telling anybody
        const typed = { email: emailField.current?.value ?? email, password: passwordField.current?.value ?? password };
        setEmail(typed.email);
        setPassword(typed.password);
        send({ ...typed, remember });
      }}
    >
      <TextField
        ref={emailField}
        label={words.email}
        name="email"
        type="email"
        // passkeys add "webauthn" to it
        autoComplete="username"
        autoCapitalize="none"
        spellCheck={false}
        autoFocus={account === undefined && hasPointer()}
        readOnly={account !== undefined}
        error={faults.email}
        value={email}
        onValueChange={(value) => {
          setEmail(value);
          changed();
        }}
      />
      <PasswordField
        ref={passwordField}
        label={words.password}
        name="password"
        autoComplete="current-password"
        autoFocus={account !== undefined && hasPointer()}
        error={faults.password}
        value={password}
        onValueChange={(value) => {
          setPassword(value);
          changed();
        }}
      />
      <CheckboxField
        label={words.remember}
        checked={remember}
        onCheckedChange={(value) => {
          setRemember(value);
          changed();
        }}
      />
      {children}
      <div className="flex flex-col gap-2">
        <ProgressButton
          type="submit"
          {...(size && { size })}
          className="w-full"
          progress={working ? 'working' : 'idle'}
          labels={{ idle: words.submit, working: words.working, done: words.done, failed: words.submit }}
        />
        {faults.whole !== undefined && <FieldError>{faults.whole}</FieldError>}
      </div>
    </form>
  );
}
