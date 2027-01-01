import { createFormHook, createFormHookContexts, useSelector } from '@tanstack/react-form';
import { useRef, useState, type ComponentProps } from 'react';
import { ApiProblem } from '../api/problem.ts';
import { isRecord } from '../api/read.ts';
import { CheckboxField, SelectField, TextareaField, TextField, type FieldProps, type Option } from './fields.tsx';
import { ProblemMessage } from './problem-message.tsx';
import { fieldText, type FieldWords } from './problem-text.ts';
import { ProgressButton, type Progress, type ProgressLabels } from './progress-button.tsx';
import { useComponentWording, type ComponentWording } from './wording.ts';

const { fieldContext, formContext, useFieldContext, useFormContext } = createFormHookContexts();

/** The message of the first thing that is wrong with this field, once it has been left or sent. */
function useFieldError(): string | undefined {
  const field = useFieldContext<unknown>();
  return useSelector(field.store, ({ meta }) => {
    if (!meta.isTouched) return undefined;
    return meta.errors.find((error): error is string => typeof error === 'string' && error !== '');
  });
}

/** What the form fills in itself. */
type Bound = 'value' | 'onValueChange' | 'error' | 'onBlur' | 'name';

function FormTextField(props: Omit<ComponentProps<typeof TextField>, Bound>) {
  const field = useFieldContext<string>();
  const error = useFieldError();
  return (
    <TextField
      {...props}
      name={field.name}
      error={error}
      value={field.state.value}
      onValueChange={field.handleChange}
      onBlur={field.handleBlur}
    />
  );
}

function FormTextareaField(props: Omit<ComponentProps<typeof TextareaField>, Bound>) {
  const field = useFieldContext<string>();
  const error = useFieldError();
  return (
    <TextareaField
      {...props}
      name={field.name}
      error={error}
      value={field.state.value}
      onValueChange={field.handleChange}
      onBlur={field.handleBlur}
    />
  );
}

function FormSelectField(props: Omit<FieldProps, 'error'> & { readonly options: readonly Option[] }) {
  const field = useFieldContext<string>();
  const error = useFieldError();
  return <SelectField {...props} error={error} value={field.state.value} onValueChange={field.handleChange} />;
}

function FormCheckboxField(props: Omit<FieldProps, 'error' | 'optional'>) {
  const field = useFieldContext<boolean>();
  const error = useFieldError();
  return <CheckboxField {...props} error={error} checked={field.state.value} onCheckedChange={field.handleChange} />;
}

/** The button that sends the form. It says "done" until something is changed again. */
function SubmitButton({
  labels,
  saved,
  ...props
}: Omit<ComponentProps<typeof ProgressButton>, 'progress' | 'labels' | 'type'> & {
  readonly labels: ProgressLabels;
  /** What useSave remembers. */
  readonly saved: object | null;
}) {
  const form = useFormContext();
  const progress = useSelector(form.store, (state): Progress => {
    if (state.isSubmitting) return 'working';
    // a refusal is written next to the fields and above the button; the button itself is ready again
    return saved !== null && state.values === saved ? 'done' : 'idle';
  });
  return <ProgressButton {...props} type="submit" progress={progress} labels={labels} />;
}

/** What is wrong with the form as a whole: no connection, no permission, or a field that is not on the page. */
function FormProblem() {
  const form = useFormContext();
  const fault = useSelector(form.store, (state) => state.errors.find(isFormFault));
  return fault ? <ProblemMessage error={fault.error} text={fault.text} again="submit" /> : null;
}

/**
 * The form of both apps: `const save = useSave(send)`, `useAppForm({ defaultValues, validators: { onSubmitAsync:
 * save.validate } })`, then `<form.AppField name="…">{(field) => <field.TextField label="…" />}</form.AppField>`.
 */
export const { useAppForm, withForm } = createFormHook({
  fieldContext,
  formContext,
  fieldComponents: {
    TextField: FormTextField,
    TextareaField: FormTextareaField,
    SelectField: FormSelectField,
    CheckboxField: FormCheckboxField,
  },
  formComponents: { SubmitButton, FormProblem },
});

/** What is wrong with the form as a whole. */
interface FormFault {
  readonly error: unknown;
  /** Where the error alone does not say it. */
  readonly text?: string;
}
const isFormFault = (value: unknown): value is FormFault => isRecord(value) && 'error' in value;

interface Refusal {
  readonly form: FormFault;
  readonly fields: Record<string, string>;
}

/** What a page calls things that can be wrong with its own fields: `{ name: { taken: '…' } }`. */
type OwnWords<Name extends string = string> = Readonly<Partial<Record<Name, FieldWords>>>;

/**
 * Puts the server's refusal where it belongs: next to the fields it names, the rest above the button. The words are
 * chosen here, by the code; what the server wrote is for whoever reads its answers.
 */
export function refusal(
  error: unknown,
  names: readonly string[],
  wording: ComponentWording,
  own: OwnWords = {},
): Refusal {
  const given = error instanceof ApiProblem ? [...error.fields] : [];
  const here = given.filter(([name]) => names.includes(name));
  return {
    form: here.length < given.length ? { error, text: wording.problems.hiddenField } : { error },
    fields: Object.fromEntries(here.map(([name, code]) => [name, fieldText(code, wording, own[name])])),
  };
}

/** Sends a form. What the server refuses is marked in the form; nothing that was typed is lost. */
export function useSave<Values extends object>(
  send: (values: Values) => Promise<unknown>,
  own?: OwnWords<keyof Values & string>,
): {
  /** The form's `validators.onSubmitAsync`. */
  readonly validate: (form: { readonly value: Values }) => Promise<Refusal | null>;
  /** The values as they were when the server took them. */
  readonly saved: Values | null;
} {
  const wording = useComponentWording();
  const [saved, setSaved] = useState<Values | null>(null);
  return {
    saved,
    validate: async ({ value }) => {
      try {
        await send(value);
      } catch (error) {
        return refusal(error, Object.keys(value), wording, own);
      }
      setSaved(value);
      return null;
    },
  };
}

/** The form element. After a refusal the keyboard goes to the first field that is wrong. */
export function Form({
  onSend,
  children,
  ...props
}: Omit<ComponentProps<'form'>, 'onSubmit' | 'noValidate' | 'ref'> & { readonly onSend: () => Promise<void> }) {
  const element = useRef<HTMLFormElement>(null);
  return (
    <form
      {...props}
      ref={element}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        event.stopPropagation();
        void onSend().then(() => {
          // the marks are on the page only after React has drawn them
          requestAnimationFrame(() => {
            element.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
          });
        });
      }}
    >
      {children}
    </form>
  );
}
