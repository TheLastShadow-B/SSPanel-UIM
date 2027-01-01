import { useId, useState, type ComponentProps, type FocusEvent, type ReactNode } from 'react';
import { Checkbox } from '../ui/checkbox.tsx';
import { Field, FieldContent, FieldError, FieldLabel } from '../ui/field.tsx';
import { Input } from '../ui/input.tsx';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select.tsx';
import { Textarea } from '../ui/textarea.tsx';
import { useComponentWording } from './wording.ts';

/**
 * What every field has. The label is never left out; an example inside the field does not replace it. There is no place
 * for a hint: a field that needs one needs a better name.
 */
export interface FieldProps {
  readonly label: string;
  readonly error?: string | undefined;
  readonly optional?: boolean | undefined;
  readonly disabled?: boolean | undefined;
}

interface Wiring {
  readonly id: string;
  readonly 'aria-describedby': string | undefined;
  readonly 'aria-invalid': true | undefined;
}

/**
 * A message is told to a screen reader once. Usually the keyboard goes to the field that is wrong, and the message is
 * told with it, as its description. When the keyboard is in the field already, that says nothing, so the message speaks
 * for itself then, and becomes the description once the field has been left.
 */
function useWiring({ error }: FieldProps): {
  readonly control: Wiring;
  readonly message: Pick<ComponentProps<typeof FieldError>, 'id' | 'role'>;
  readonly area: Pick<ComponentProps<typeof Field>, 'onFocus' | 'onBlur'>;
} {
  const id = useId();
  const errorId = `${id}-error`;
  const [isHere, setIsHere] = useState(false);
  /** What was wrong when the keyboard came to the field, and still is. */
  const [known, setKnown] = useState<string>();
  if (error === undefined && known !== undefined) setKnown(undefined);
  const isNews = isHere && error !== known;
  const isControl = (event: FocusEvent): boolean => event.target.id === id;
  return {
    control: {
      id,
      'aria-describedby': error === undefined || isNews ? undefined : errorId,
      'aria-invalid': error === undefined ? undefined : true,
    },
    message: { id: errorId, role: isNews ? 'alert' : undefined },
    area: {
      onFocus: (event) => {
        if (!isControl(event)) return;
        setIsHere(true);
        setKnown(error);
      },
      onBlur: (event) => {
        if (isControl(event)) setIsHere(false);
      },
    },
  };
}

/** Label above, control, then what is wrong with it. For a control that has no field of its own below. */
export function FieldFrame({ children, ...props }: FieldProps & { readonly children: (control: Wiring) => ReactNode }) {
  const wording = useComponentWording();
  const { control, message, area } = useWiring(props);
  const { label, error, optional, disabled } = props;
  return (
    <Field data-invalid={error !== undefined} data-disabled={disabled} {...area}>
      <FieldLabel htmlFor={control.id}>{optional ? wording.optional(label) : label}</FieldLabel>
      {children(control)}
      {error !== undefined && <FieldError {...message}>{error}</FieldError>}
    </Field>
  );
}

type OwnProps = keyof FieldProps | 'id' | 'value' | 'onChange' | 'aria-describedby' | 'aria-invalid' | 'children';

export function TextField({
  label,
  error,
  optional,
  disabled,
  value,
  onValueChange,
  ...input
}: FieldProps &
  Omit<ComponentProps<typeof Input>, OwnProps> & {
    readonly value: string;
    readonly onValueChange: (value: string) => void;
  }) {
  return (
    <FieldFrame label={label} error={error} optional={optional} disabled={disabled}>
      {(control) => (
        <Input
          {...input}
          {...control}
          disabled={disabled}
          value={value}
          onChange={(event) => {
            onValueChange(event.target.value);
          }}
        />
      )}
    </FieldFrame>
  );
}

export function TextareaField({
  label,
  error,
  optional,
  disabled,
  value,
  onValueChange,
  ...input
}: FieldProps &
  Omit<ComponentProps<typeof Textarea>, OwnProps> & {
    readonly value: string;
    readonly onValueChange: (value: string) => void;
  }) {
  return (
    <FieldFrame label={label} error={error} optional={optional} disabled={disabled}>
      {(control) => (
        <Textarea
          {...input}
          {...control}
          disabled={disabled}
          value={value}
          onChange={(event) => {
            onValueChange(event.target.value);
          }}
        />
      )}
    </FieldFrame>
  );
}

export interface Option<Value extends string = string> {
  readonly value: Value;
  readonly label: string;
}

export function SelectField<Value extends string>({
  options,
  value,
  onValueChange,
  ...frame
}: FieldProps & {
  readonly options: readonly Option<Value>[];
  readonly value: Value;
  readonly onValueChange: (value: Value) => void;
}) {
  return (
    <FieldFrame {...frame}>
      {(control) => (
        <Select
          items={options}
          value={value}
          disabled={frame.disabled ?? false}
          onValueChange={(next) => {
            if (next !== null) onValueChange(next);
          }}
        >
          <SelectTrigger {...control}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent alignItemWithTrigger={false} align="start">
            {options.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </FieldFrame>
  );
}

/** The label stands beside the box and can be pressed too. */
export function CheckboxField({
  checked,
  onCheckedChange,
  ...props
}: Omit<FieldProps, 'optional'> & {
  readonly checked: boolean;
  readonly onCheckedChange: (checked: boolean) => void;
}) {
  const { label, error, disabled = false } = props;
  const { control, message, area } = useWiring(props);
  return (
    <Field orientation="horizontal" data-invalid={error !== undefined} data-disabled={disabled} {...area}>
      <Checkbox
        {...control}
        checked={checked}
        disabled={disabled}
        onCheckedChange={(next) => {
          onCheckedChange(next);
        }}
      />
      <FieldContent>
        <FieldLabel htmlFor={control.id} className="leading-6">
          {label}
        </FieldLabel>
        {error !== undefined && <FieldError {...message}>{error}</FieldError>}
      </FieldContent>
    </Field>
  );
}
