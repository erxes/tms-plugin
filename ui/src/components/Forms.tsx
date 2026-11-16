import type { Icon } from '@tabler/icons-react';
import {
  Checkbox,
  Input,
  PanelFormLayout,
  PanelFormRow,
  PanelSection,
  Select,
  Textarea,
} from 'erxes-ui';
import { type ComponentProps, type ReactNode, useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { text } from '../lib/form.ts';
import { label as labelOf } from '../lib/format.ts';
import { ErrorText } from './Page.tsx';

type Named = { label: string; name: string; icon?: Icon; hint?: string };

/** One field of a native form, as a row of core's side panel: `name` is the form field. */
export const FormInput = ({
  label,
  icon,
  hint,
  ...props
}: Named & ComponentProps<typeof Input>) => {
  const id = useId();

  return (
    <PanelFormRow label={label} icon={icon} hint={hint} htmlFor={id} required={props.required}>
      <Input id={id} variant="bordered" text="sm" {...props} />
    </PanelFormRow>
  );
};

export const FormTextarea = ({
  label,
  icon,
  hint,
  ...props
}: Named & ComponentProps<typeof Textarea>) => {
  const id = useId();

  return (
    <PanelFormRow label={label} icon={icon} hint={hint} htmlFor={id} required={props.required}>
      <Textarea id={id} {...props} />
    </PanelFormRow>
  );
};

/** A yes or no; the form gets `on` when it is ticked. */
export const FormCheck = ({
  label,
  icon,
  hint,
  name,
  defaultChecked,
}: Named & { defaultChecked?: boolean }) => {
  const id = useId();

  return (
    <PanelFormRow label={label} icon={icon} hint={hint} htmlFor={id}>
      <Checkbox id={id} name={name} defaultChecked={defaultChecked} />
    </PanelFormRow>
  );
};

/** A choice; `options` are values, shown as labels unless `names` gives one. */
export const FormSelect = ({
  label,
  icon,
  hint,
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
    <PanelFormRow label={label} icon={icon} hint={hint} htmlFor={id} required={required}>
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
    </PanelFormRow>
  );
};

/**
 * A native form in core's panel layout: its rows, the API's refusal, then Cancel and Save.
 * Without `onCancel`, Cancel puts the fields back.
 */
export const SaveForm = ({
  save,
  error,
  pending,
  submit,
  onCancel,
  children,
}: {
  save: (form: FormData) => void;
  error: { message: string } | null;
  pending: boolean;
  submit?: string;
  onCancel?: () => void;
  children: ReactNode;
}) => {
  const { t } = useTranslation('tms');
  const form = useRef<HTMLFormElement>(null);

  return (
    <form
      ref={form}
      onSubmit={(event) => {
        event.preventDefault();
        save(new FormData(event.currentTarget));
      }}
      className="flex min-h-0 flex-1 flex-col"
    >
      <PanelFormLayout
        onCancel={onCancel ?? (() => form.current?.reset())}
        saving={pending}
        saveLabel={submit ?? t('Save')}
      >
        {children}
        <ErrorText error={error} />
      </PanelFormLayout>
    </form>
  );
};

/** Asks why, then `onSubmit` gets the reason. */
export const ReasonForm = ({
  title,
  submit,
  mutation,
  onSubmit,
  onCancel,
  children,
}: {
  title: string;
  submit: string;
  mutation: { error: { message: string } | null; isPending: boolean };
  onSubmit: (reason: string) => void;
  onCancel: () => void;
  children?: ReactNode;
}) => {
  const { t } = useTranslation('tms');

  return (
    <PanelSection title={title}>
      <SaveForm
        save={(form) => onSubmit(text(form, 'reason'))}
        error={mutation.error}
        pending={mutation.isPending}
        submit={submit}
        onCancel={onCancel}
      >
        {children}
        <FormTextarea label={t('Reason')} name="reason" required rows={3} />
      </SaveForm>
    </PanelSection>
  );
};
