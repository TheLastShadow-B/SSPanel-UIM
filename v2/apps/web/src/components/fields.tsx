import { useId, type ComponentProps, type ReactNode } from 'react';
import { Checkbox } from '../ui/checkbox.tsx';
import { Field, FieldContent, FieldDescription, FieldError, FieldLabel } from '../ui/field.tsx';
import { Input } from '../ui/input.tsx';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select.tsx';
import { Textarea } from '../ui/textarea.tsx';
import { useComponentWording } from './wording.ts';

/** What every field has. The label is never left out; an example inside the field does not replace it. */
export interface FieldProps {
  readonly label: string;
  readonly help?: ReactNode | undefined;
  readonly error?: string | undefined;
  readonly optional?: boolean | undefined;
  readonly disabled?: boolean | undefined;
}

interface Wiring {
  readonly id: string;
  readonly 'aria-describedby': string | undefined;
  readonly 'aria-invalid': true | undefined;
}

function useWiring({ help, error }: FieldProps): Wiring & { readonly helpId: string; readonly errorId: string } {
  const id = useId();
  const helpId = `${id}-help`;
  const errorId = `${id}-error`;
  const described = [error === undefined ? null : errorId, help === undefined ? null : helpId].filter(Boolean);
  return {
    id,
    helpId,
    errorId,
    'aria-describedby': described.length > 0 ? described.join(' ') : undefined,
    'aria-invalid': error === undefined ? undefined : true,
  };
}

/** Label above, control, then what is wrong with it, then help. For a control that has no field of its own below. */
export function FieldFrame({ children, ...props }: FieldProps & { readonly children: (control: Wiring) => ReactNode }) {
  const wording = useComponentWording();
  const { helpId, errorId, ...control } = useWiring(props);
  const { label, help, error, optional, disabled } = props;
  return (
    <Field data-invalid={error !== undefined} data-disabled={disabled}>
      <FieldLabel htmlFor={control.id}>
        {label}
        {optional && <span className="font-normal text-muted-foreground">{wording.optional}</span>}
      </FieldLabel>
      {children(control)}
      {error !== undefined && <FieldError id={errorId}>{error}</FieldError>}
      {help !== undefined && <FieldDescription id={helpId}>{help}</FieldDescription>}
    </Field>
  );
}

type OwnProps = keyof FieldProps | 'id' | 'value' | 'onChange' | 'aria-describedby' | 'aria-invalid' | 'children';

export function TextField({
  label,
  help,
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
    <FieldFrame label={label} help={help} error={error} optional={optional} disabled={disabled}>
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
  help,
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
    <FieldFrame label={label} help={help} error={error} optional={optional} disabled={disabled}>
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
          <SelectTrigger {...control} className="w-full">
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
  const { label, help, error, disabled = false } = props;
  const { helpId, errorId, id, ...control } = useWiring(props);
  return (
    <Field orientation="horizontal" data-invalid={error !== undefined} data-disabled={disabled}>
      <Checkbox
        {...control}
        id={id}
        checked={checked}
        disabled={disabled}
        onCheckedChange={(next) => {
          onCheckedChange(next);
        }}
      />
      <FieldContent>
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        {error !== undefined && <FieldError id={errorId}>{error}</FieldError>}
        {help !== undefined && <FieldDescription id={helpId}>{help}</FieldDescription>}
      </FieldContent>
    </Field>
  );
}
