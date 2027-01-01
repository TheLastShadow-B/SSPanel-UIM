import { cn } from 'cn';
import { useState, type ComponentProps } from 'react';
import Eye from 'reicon-react/icons/Eye';
import EyeOff from 'reicon-react/icons/EyeOff';
import { Button } from '../ui/button.tsx';
import { Input } from '../ui/input.tsx';
import { FieldFrame } from './fields.tsx';
import { Icon } from './icon.tsx';
import { useComponentWording } from './wording.ts';

/**
 * A password that somebody types, with a button that shows it. The button is seen while the pointer is over the field or
 * the keyboard is in it, and stays while the password is shown. Where no pointer can rest on anything, it is there as
 * soon as there is something to show.
 */
export function PasswordField({
  label,
  error,
  value,
  onValueChange,
  ...input
}: Pick<ComponentProps<typeof Input>, 'ref' | 'name' | 'autoComplete' | 'autoFocus'> & {
  readonly label: string;
  readonly error?: string | undefined;
  readonly value: string;
  readonly onValueChange: (value: string) => void;
}) {
  const { signIn } = useComponentWording();
  const [shown, setShown] = useState(false);
  return (
    <FieldFrame label={label} error={error}>
      {(control) => (
        <div className="reveal-area relative" data-busy={shown || undefined}>
          <Input
            {...input}
            {...control}
            type={shown ? 'text' : 'password'}
            // while it is shown it is a text, which some browsers correct, or send away to have it checked
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            className="pr-12"
            value={value}
            onChange={(event) => {
              onValueChange(event.target.value);
            }}
          />
          <Button
            variant="ghost"
            size="icon"
            className={cn(
              'reveal absolute top-0 right-0 text-muted-foreground',
              value === '' && !shown && 'touch:invisible',
            )}
            aria-label={shown ? signIn.hidePassword : signIn.showPassword}
            onClick={() => {
              setShown(!shown);
            }}
          >
            <Icon of={shown ? EyeOff : Eye} />
          </Button>
        </div>
      )}
    </FieldFrame>
  );
}
