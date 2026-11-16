import { type Icon, IconMessage } from '@tabler/icons-react';
import {
  Checkbox,
  Combobox,
  Command,
  DatePicker,
  Input,
  PanelFormLayout,
  PanelFormRow,
  PanelSection,
  Popover,
  Select,
  Textarea,
  TimeField,
  toIsoDay,
} from 'erxes-ui';
import {
  type ComponentProps,
  createContext,
  type ReactNode,
  use,
  useId,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { text } from '~/lib/form.ts';
import { label as labelOf } from '~/lib/format.ts';
import { ErrorText } from './Page.tsx';

type Named = { label: string; name: string; icon: Icon; hint?: string };

const FormErrors = createContext<Record<string, string>>({});

export const useError = (name: string) => use(FormErrors)[name];

const PICKED = 'data-required-pick';

export const PickedInput = ({ name, value }: { name: string; value: string }) => (
  <input type="hidden" name={name} value={value} {...{ [PICKED]: '' }} />
);

export const FormInput = ({
  label,
  icon,
  hint,
  ...props
}: Named & Omit<ComponentProps<typeof Input>, 'name'>) => {
  const id = useId();

  return (
    <PanelFormRow
      label={label}
      icon={icon}
      hint={hint}
      htmlFor={id}
      required={props.required}
      error={useError(props.name)}
    >
      <Input id={id} variant="bordered" text="sm" {...props} />
    </PanelFormRow>
  );
};

export const FormTextarea = ({
  label,
  icon,
  hint,
  ...props
}: Named & Omit<ComponentProps<typeof Textarea>, 'name'>) => {
  const id = useId();

  return (
    <PanelFormRow
      label={label}
      icon={icon}
      hint={hint}
      htmlFor={id}
      required={props.required}
      error={useError(props.name)}
    >
      <Textarea id={id} {...props} />
    </PanelFormRow>
  );
};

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

interface Choice {
  options: readonly string[];
  names?: Record<string, string>;
  defaultValue?: string;
  required?: boolean;
  onChange?: (value: string) => void;
}

const SEARCH_FROM = 8;

const startOf = ({ options, defaultValue, required }: Choice) => {
  if (defaultValue !== undefined && options.includes(defaultValue)) return defaultValue;

  return required && options.length === 1 ? (options[0] ?? '') : '';
};

const SearchPicker = ({
  id,
  name,
  options,
  names,
  value,
  required,
  onPick,
}: {
  id: string;
  name: string;
  options: readonly string[];
  names: (option: string) => string;
  value: string;
  required?: boolean;
  onPick: (value: string) => void;
}) => {
  const { t } = useTranslation('tms');
  const [open, setOpen] = useState(false);

  return (
    <>
      <input type="hidden" name={name} value={value} {...{ [PICKED]: required ? '' : undefined }} />
      <Popover open={open} onOpenChange={setOpen}>
        <Combobox.Trigger id={id} variant="bordered" className="w-full">
          <Combobox.Value value={value ? names(value) : undefined} placeholder={t('Pick one')} />
        </Combobox.Trigger>
        <Combobox.Content>
          <Command>
            <Command.Input placeholder={t('Search')} />
            <Command.List>
              <Command.Empty>{t('Nothing matches')}</Command.Empty>
              {options.map((option) => (
                <Command.Item
                  key={option}
                  value={names(option)}
                  onSelect={() => {
                    onPick(option);
                    setOpen(false);
                  }}
                >
                  {names(option)}
                  <Combobox.Check checked={option === value} />
                </Command.Item>
              ))}
            </Command.List>
          </Command>
        </Combobox.Content>
      </Popover>
    </>
  );
};

export const FormSelect = ({ label, icon, hint, name, ...choice }: Named & Choice) => {
  const id = useId();
  const { options, names, required, onChange } = choice;
  const [value, setValue] = useState(() => startOf(choice));
  const nameOf = (option: string) => names?.[option] ?? labelOf(option);

  const pick = (next: string) => {
    setValue(next);
    onChange?.(next);
  };

  return (
    <PanelFormRow
      label={label}
      icon={icon}
      hint={hint}
      htmlFor={id}
      required={required}
      error={useError(name)}
    >
      {options.length > SEARCH_FROM ? (
        <SearchPicker
          id={id}
          name={name}
          options={options}
          names={nameOf}
          value={value}
          required={required}
          onPick={pick}
        />
      ) : (
        <Select
          name={name}
          value={value}
          required={required}
          onValueChange={(next) => pick(typeof next === 'string' ? next : '')}
        >
          <Select.Trigger id={id} variant="bordered">
            <Select.Value>{(current: unknown) => (current ? nameOf(String(current)) : '')}</Select.Value>
          </Select.Trigger>
          <Select.Content align="start">
            {options.map((option) => (
              <Select.Item key={option} value={option} className="h-7">
                {nameOf(option)}
              </Select.Item>
            ))}
          </Select.Content>
        </Select>
      )}
    </PanelFormRow>
  );
};

const dayOf = (value: string) => (value ? new Date(`${value}T00:00:00`) : undefined);

const DayPicker = ({
  name,
  value,
  required,
  onChange,
}: {
  name: string;
  value: string;
  required?: boolean;
  onChange: (value: string) => void;
}) => (
  <>
    <input type="hidden" name={name} value={value} {...{ [PICKED]: required ? '' : undefined }} />
    <DatePicker
      placeholder="YYYY/MM/DD"
      value={dayOf(value)}
      defaultMonth={dayOf(value)}
      onChange={(date) => onChange(date instanceof Date ? toIsoDay(date) : '')}
    />
  </>
);

export const FormDate = ({
  label,
  icon,
  hint,
  name,
  defaultValue = '',
  required,
  onChange,
}: Named & { defaultValue?: string; required?: boolean; onChange?: (day: string) => void }) => {
  const [value, setValue] = useState(defaultValue);

  return (
    <PanelFormRow label={label} icon={icon} hint={hint} required={required} error={useError(name)}>
      <DayPicker
        name={name}
        value={value}
        required={required}
        onChange={(day) => {
          setValue(day);
          onChange?.(day);
        }}
      />
    </PanelFormRow>
  );
};

export const FormTime = ({
  label,
  icon,
  hint,
  name,
  defaultValue = '',
}: Named & { defaultValue?: string }) => {
  const id = useId();

  return (
    <PanelFormRow label={label} icon={icon} hint={hint} htmlFor={id} error={useError(name)}>
      <TimeField id={id} name={name} defaultValue={defaultValue} />
    </PanelFormRow>
  );
};

export const FormDateTime = ({
  label,
  icon,
  hint,
  name,
  defaultValue = '',
}: Named & { defaultValue?: string }) => {
  const [day, setDay] = useState(defaultValue.slice(0, 10));
  const [time, setTime] = useState(defaultValue.slice(11, 16));

  return (
    <PanelFormRow label={label} icon={icon} hint={hint} error={useError(name)}>
      <input type="hidden" name={name} value={day ? `${day}T${time || '00:00'}` : ''} />
      <div className="grid grid-cols-[1fr_6rem] gap-1">
        <DayPicker name={`${name}.day`} value={day} onChange={setDay} />
        <TimeField
          aria-label={label}
          value={time}
          onValueChange={(next) => setTime(String(next))}
        />
      </div>
    </PanelFormRow>
  );
};

export const FormGroup = ({ title, children }: { title: string; children: ReactNode }) => (
  <PanelSection title={title} nested>
    {children}
  </PanelSection>
);

const problemsOf = (form: HTMLFormElement, pick: string) => {
  const found: Record<string, string> = {};

  for (const element of form.elements) {
    if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) continue;

    if (!element.name || found[element.name]) continue;

    if (element.type === 'hidden') {
      if (element.hasAttribute(PICKED) && !element.value) found[element.name] = pick;
    } else if (!element.checkValidity()) {
      found[element.name] = element.validationMessage;
    }
  }

  return found;
};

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
  const [problems, setProblems] = useState<Record<string, string>>({});

  return (
    <form
      ref={form}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();

        const found = problemsOf(event.currentTarget, t('Pick one'));

        setProblems(found);

        if (!Object.keys(found).length) save(new FormData(event.currentTarget));
      }}
      className="flex min-h-0 flex-1 flex-col"
    >
      <FormErrors value={problems}>
        <PanelFormLayout
          onCancel={onCancel ?? (() => form.current?.reset())}
          saving={pending}
          saveLabel={submit ?? t('Save')}
        >
          {children}
          <ErrorText error={error} />
        </PanelFormLayout>
      </FormErrors>
    </form>
  );
};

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
        <FormTextarea label={t('Reason')} icon={IconMessage} name="reason" required rows={3} />
      </SaveForm>
    </PanelSection>
  );
};
