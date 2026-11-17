import type { Icon } from '@tabler/icons-react';
import {
  Combobox,
  Command,
  Input,
  PanelFormLayout,
  PanelFormRow,
  PanelSection,
  Popover,
  Select,
  Textarea,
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
import { label as labelOf } from '~/lib/format.ts';
import { ErrorText } from './Page.tsx';

export type Named = { label: string; name: string; icon: Icon; hint?: string };

const FormErrors = createContext<Record<string, string>>({});

export const useError = (name: string) => use(FormErrors)[name];

export const PICKED = 'data-required-pick';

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

interface Choice {
  options: readonly string[];
  names?: Record<string, string>;
  defaultValue?: string;
  required?: boolean;
  onChange?: (value: string) => void;
}

const SEARCH_FROM = 8;

/**
 * A short required list starts on its first option; a long one starts empty, so the member picks
 * (a tour's currency is never AED because AED sorts first).
 */
const startOf = ({ options, defaultValue, required }: Choice) => {
  if (defaultValue !== undefined && options.includes(defaultValue)) return defaultValue;

  return required && options.length <= SEARCH_FROM ? (options[0] ?? '') : '';
};

export const SearchPicker = ({
  id,
  name,
  options,
  names,
  value,
  required,
  placeholder,
  disabled,
  onPick,
}: {
  id: string;
  name: string;
  options: readonly string[];
  names: (option: string) => string;
  value: string;
  required?: boolean;
  placeholder?: string;
  disabled?: boolean;
  onPick: (value: string) => void;
}) => {
  const { t } = useTranslation('tms');
  const [open, setOpen] = useState(false);

  return (
    <>
      <input type="hidden" name={name} value={value} {...{ [PICKED]: required ? '' : undefined }} />
      <Popover open={open} onOpenChange={setOpen}>
        <Combobox.Trigger id={id} variant="bordered" className="w-full" disabled={disabled}>
          <Combobox.Value
            value={value ? names(value) : undefined}
            placeholder={placeholder ?? t('Pick one')}
          />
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
  const [picked, setValue] = useState<string | null>(null);
  const value = picked ?? startOf(choice);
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
            <Select.Value>
              {(current: unknown) =>
                typeof current === 'string' && current ? nameOf(current) : ''
              }
            </Select.Value>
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

export const FormGroup = ({ title, children }: { title: string; children: ReactNode }) => (
  <PanelSection title={title} nested>
    {children}
  </PanelSection>
);

type Field = HTMLInputElement | HTMLTextAreaElement;

type Translate = ReturnType<typeof useTranslation<'tms'>>['t'];

/**
 * What is wrong with a field, in the member's language: the browser words its own message in
 * the browser's language.
 */
const problemOf = (element: Field, t: Translate) => {
  const { validity } = element;

  if (validity.valueMissing) return t('Fill this in');

  if (validity.badInput) return t('Enter a number');

  if (validity.typeMismatch) {
    return element.type === 'email' ? t('Enter an email address') : t('Enter a web address');
  }

  if (validity.rangeUnderflow) return t('At least {{min}}', { min: element.getAttribute('min') });

  if (validity.rangeOverflow) return t('At most {{max}}', { max: element.getAttribute('max') });

  if (validity.stepMismatch) return t('Enter a whole number');

  if (validity.tooLong) return t('At most {{max}} characters', { max: element.maxLength });

  return t('Check the format');
};

const problemsOf = (form: HTMLFormElement, t: Translate) => {
  const found: Record<string, string> = {};

  for (const element of form.elements) {
    if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) continue;

    if (!element.name || found[element.name]) continue;

    if (element.type === 'hidden') {
      if (element.hasAttribute(PICKED) && !element.value) found[element.name] = t('Pick one');
    } else if (!element.checkValidity()) {
      found[element.name] = problemOf(element, t);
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

        const found = problemsOf(event.currentTarget, t);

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
