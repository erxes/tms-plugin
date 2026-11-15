import { Button, Input, Select, Sheet, Textarea } from 'erxes-ui';
import { type ComponentProps, type ReactNode, useEffect, useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { text } from '../lib/form.ts';
import { label as labelOf } from '../lib/format.ts';
import { ErrorText, Field } from './Page.tsx';

type Named = { label: string; name: string };

/** A labelled input in a native form: `name` is the form field. */
export const FormInput = ({ label, ...props }: Named & ComponentProps<typeof Input>) => {
  const id = useId();

  return (
    <Field label={label} htmlFor={id}>
      <Input id={id} {...props} />
    </Field>
  );
};

export const FormTextarea = ({ label, ...props }: Named & ComponentProps<typeof Textarea>) => {
  const id = useId();

  return (
    <Field label={label} htmlFor={id}>
      <Textarea id={id} {...props} />
    </Field>
  );
};

/** A labelled choice; `options` are values, shown as labels unless `names` gives one. */
export const FormSelect = ({
  label,
  name,
  options,
  names,
  defaultValue,
  required,
  onChange,
}: Named & {
  options: readonly string[];
  names?: Record<string, string>;
  defaultValue?: string;
  required?: boolean;
  onChange?: (value: string) => void;
}) => {
  const id = useId();

  return (
    <Field label={label} htmlFor={id}>
      <Select
        name={name}
        defaultValue={defaultValue ?? ''}
        required={required}
        onValueChange={onChange}
      >
        <Select.Trigger id={id}>
          <Select.Value />
        </Select.Trigger>
        <Select.Content>
          {options.map((option) => (
            <Select.Item key={option} value={option}>
              {names?.[option] ?? labelOf(option)}
            </Select.Item>
          ))}
        </Select.Content>
      </Select>
    </Field>
  );
};

/** A native form with its error and a submit button. */
export const SaveForm = ({
  save,
  error,
  pending,
  submit,
  children,
}: {
  save: (form: FormData) => void;
  error: { message: string } | null;
  pending: boolean;
  submit?: string;
  children: ReactNode;
}) => {
  const { t } = useTranslation('tms');
  const form = useRef<HTMLFormElement>(null);
  const wasPending = useRef(pending);

  useEffect(() => {
    if (wasPending.current && !pending && !error) form.current?.reset();
    wasPending.current = pending;
  }, [pending, error]);

  return (
    <form
      ref={form}
      onSubmit={(event) => {
        event.preventDefault();
        save(new FormData(event.currentTarget));
      }}
      className="flex flex-col gap-4"
    >
      {children}
      <ErrorText error={error} />
      <div>
        <Button type="submit" disabled={pending}>
          {submit ?? t('Save')}
        </Button>
      </div>
    </form>
  );
};

/** A side sheet holding one form; the form unmounts when it closes. `wide` fits a table. */
export const FormSheet = ({
  open,
  onClose,
  title,
  wide = false,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  wide?: boolean;
  children: ReactNode;
}) => (
  <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
    <Sheet.View className={wide ? 'sm:max-w-3xl lg:w-4/6' : 'sm:max-w-lg'}>
      <Sheet.Header>
        <Sheet.Title>{title}</Sheet.Title>
        <Sheet.Description className="sr-only">{title}</Sheet.Description>
        <Sheet.Close />
      </Sheet.Header>
      <Sheet.Content className="overflow-y-auto">{open && children}</Sheet.Content>
    </Sheet.View>
  </Sheet>
);

/** Asks why before a cancellation; `onSubmit` gets the reason. */
export const ReasonSheet = ({
  open,
  onClose,
  title,
  submit,
  mutation,
  onSubmit,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  submit: string;
  mutation: { error: { message: string } | null; isPending: boolean };
  onSubmit: (reason: string) => void;
  children?: ReactNode;
}) => {
  const { t } = useTranslation('tms');

  return (
    <FormSheet open={open} onClose={onClose} title={title}>
      <SaveForm
        save={(form) => onSubmit(text(form, 'reason'))}
        error={mutation.error}
        pending={mutation.isPending}
        submit={submit}
      >
        {children}
        <FormTextarea label={t('Reason')} name="reason" required rows={3} />
      </SaveForm>
    </FormSheet>
  );
};
