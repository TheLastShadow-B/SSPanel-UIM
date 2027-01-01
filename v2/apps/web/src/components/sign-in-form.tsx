import type { NewSession } from '@panel/contract';
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { failedWith } from '../api/problem.ts';
import { FieldError } from '../ui/field.tsx';
import { CheckboxField, TextField } from './fields.tsx';
import { PasswordField } from './password-field.tsx';
import { fieldText, problemText } from './problem-text.ts';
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
  if (failedWith(error, 'validation_failed')) {
    const [email, password] = [error.fields.get('email'), error.fields.get('password')];
    if (email !== undefined || password !== undefined) {
      return {
        email: email === undefined ? email : fieldText(email, wording, { too_large: wording.signIn.longEmail }),
        password: password === undefined ? password : fieldText(password, wording),
      };
    }
  }
  return { whole: text };
}

/** The keyboard on a phone covers half of the page, so it comes only when somebody asks for it. */
export const hasPointer = (): boolean => matchMedia('(pointer: fine)').matches;

/**
 * Email address and password. The screen and the window that asks again are both this form, so they wait and speak alike.
 * The password is nowhere but in this form, and is gone with it.
 *
 * When it opens as a page, the keyboard goes to its first field by itself. A window has to say where it goes, because it
 * brings the keyboard back to where it was afterwards: `passwordField` is for that.
 */
export function SignInForm({
  account,
  isRemembered = false,
  signIn,
  size,
  passwordField,
  children,
}: {
  /** Only this account may sign in. Without it somebody types their own. */
  readonly account?: string;
  readonly isRemembered?: boolean;
  readonly signIn: SignIn;
  readonly size?: 'lg';
  readonly passwordField?: RefObject<HTMLInputElement | null>;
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
  const [isCorrected, setIsCorrected] = useState(false);
  const emailField = useRef<HTMLInputElement>(null);
  const ownPasswordField = useRef<HTMLInputElement>(null);
  const passwordInput = passwordField ?? ownPasswordField;
  /** The try that is under way. There is one at most, however often the button is pressed. */
  const underWay = useRef<{ readonly gone: AbortController; readonly stop: AbortController } | null>(null);
  /** What somebody corrected and sent meanwhile. It goes out when that try is refused. */
  const kept = useRef<NewSession | null>(null);

  useEffect(() => {
    const field = passwordInput.current;
    return () => {
      underWay.current?.gone.abort();
      kept.current = null;
      // A browser can keep a field that is no longer on the page for a long time, above all when the keyboard was in it.
      // So the password is taken out of it; React has written it into the attribute as well.
      if (field) field.value = field.defaultValue = '';
    };
  }, [passwordInput]);
  useEffect(() => {
    if (faults.email !== undefined) emailField.current?.focus();
    else if (faults.password !== undefined) {
      passwordInput.current?.focus();
      passwordInput.current?.select();
    }
  }, [faults, passwordInput]);

  const changed = (): void => {
    setFaults({});
    setIsCorrected(true);
    underWay.current?.stop.abort();
    kept.current = null;
  };

  const send = (given: NewSession): void => {
    if (underWay.current) {
      // without a change the answer that is on its way is the answer to this as well
      if (underWay.current.stop.signal.aborted) kept.current = given;
      return;
    }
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
    setIsCorrected(false);
    setWorking(true);
    signIn(given, { gone: own.gone.signal, stop: own.stop.signal })
      .then(
        () => {
          kept.current = null;
        },
        (error: unknown) => {
          // an answer about something that is no longer there helps nobody
          if (!own.gone.signal.aborted && !own.stop.signal.aborted) setFaults(faultsOf(error, wording));
        },
      )
      .finally(() => {
        const next = kept.current;
        underWay.current = kept.current = null;
        setWorking(false);
        if (next) send(next);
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
        const typed = { email: emailField.current?.value ?? email, password: passwordInput.current?.value ?? password };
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
        ref={passwordInput}
        label={words.password}
        name="password"
        autoComplete="current-password"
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
          takesMore={isCorrected}
          labels={{ idle: words.submit, working: words.working, done: words.done, failed: words.submit }}
        />
        {faults.whole !== undefined && <FieldError>{faults.whole}</FieldError>}
      </div>
    </form>
  );
}
