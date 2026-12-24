import type { Icon } from '@tabler/icons-react';
import { Combobox, Command, Input, PanelSection, Popover, Select, Textarea } from 'erxes-ui';
import {
  type ChangeEvent,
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
import { FormRow, StackedForm, usePickerLabel, useRowState } from './StackedRow.tsx';

export type Named = {
  label: string;
  name: string;
  icon: Icon;
  hint?: string;
  /** On a wide page the field takes both columns. */
  wide?: boolean;
};

export const FormErrors = createContext<Record<string, string>>({});

/** True inside a form the member may look at but not change. */
export const FormReadOnly = createContext(false);

/** The problems the last submit found, by field name. */
export const useErrors = () => use(FormErrors);

export const useError = (name: string) => useErrors()[name];

// Clearing one message must not change which itinerary day a failed submit selected.
export const useInputError = (name: string) => {
  const problems = useErrors();
  const [corrected, setCorrected] = useState<typeof problems>();
  const error = corrected === problems ? undefined : problems[name];

  const validate = (event: ChangeEvent<HTMLInputElement>) => {
    if (problems[name]) setCorrected(event.currentTarget.validity.valid ? problems : undefined);
  };

  return { error, validate };
};

export const PICKED = 'data-required-pick';

export const PickedInput = ({ name, value }: { name: string; value: string }) => (
  <input type="hidden" name={name} value={value} {...{ [PICKED]: '' }} />
);

export const FormInput = ({
  label,
  icon,
  hint,
  wide,
  ...props
}: Named & Omit<ComponentProps<typeof Input>, 'name'>) => {
  const id = useId();
  const { error, validate } = useInputError(props.name);
  const state = useRowState(id, error, hint);

  return (
    <FormRow
      label={label}
      icon={icon}
      hint={hint}
      htmlFor={id}
      wide={wide}
      required={props.required}
      error={props.readOnly ? undefined : error}
    >
      <Input
        id={id}
        {...state}
        variant="bordered"
        text="sm"
        {...props}
        onChange={(event) => {
          validate(event);
          props.onChange?.(event);
        }}
      />
    </FormRow>
  );
};

export const FormTextarea = ({
  label,
  icon,
  hint,
  wide = true,
  ...props
}: Named & Omit<ComponentProps<typeof Textarea>, 'name'>) => {
  const id = useId();
  const error = useError(props.name);
  const state = useRowState(id, error, hint);

  return (
    <FormRow
      label={label}
      icon={icon}
      hint={hint}
      htmlFor={id}
      wide={wide}
      required={props.required}
      error={error}
    >
      <Textarea id={id} {...state} {...props} />
    </FormRow>
  );
};

interface Choice {
  options: readonly string[];
  names?: Record<string, string>;
  placeholder?: string;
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
  const label = usePickerLabel(id);

  return (
    <>
      <input type="hidden" name={name} value={value} {...{ [PICKED]: required ? '' : undefined }} />
      <Popover open={open} onOpenChange={setOpen}>
        <Combobox.Trigger
          id={id}
          {...label}
          variant="bordered"
          className="w-full"
          disabled={disabled}
        >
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

type SelectField = Omit<Named, 'hint'> &
  Choice & {
    hint?: string | ((value: string) => string | undefined);
  };

export const FormSelect = ({ label, icon, hint, name, ...choice }: SelectField) => {
  const id = useId();
  const { options, names, required, onChange } = choice;
  const [picked, setValue] = useState<string | null>(null);
  const value = picked ?? startOf(choice);
  const error = useError(name);
  const nameOf = (option: string) => names?.[option] ?? labelOf(option);
  const shownHint = typeof hint === 'function' ? hint(value) : hint;
  const shownError = value || !required ? undefined : error;
  const state = useRowState(id, shownError, shownHint);
  const marker = useRef<HTMLSpanElement>(null);
  // A disabled fieldset turns the select's button off but not its look: the select needs telling.
  const readOnly = use(FormReadOnly);

  // A pick sets the value without a native event; one bubbles from here, so the form around it
  // hears the change as it hears typing.
  const pick = (next: string) => {
    setValue(next);
    onChange?.(next);
    marker.current?.dispatchEvent(new Event('input', { bubbles: true }));
  };

  return (
    <FormRow
      label={label}
      icon={icon}
      hint={shownHint}
      htmlFor={id}
      required={required}
      error={shownError}
    >
      <span ref={marker} hidden />
      {options.length > SEARCH_FROM ? (
        <SearchPicker
          id={id}
          name={name}
          options={options}
          names={nameOf}
          placeholder={choice.placeholder}
          value={value}
          required={required}
          onPick={pick}
        />
      ) : (
        <Select
          name={name}
          value={value}
          required={required}
          disabled={readOnly}
          onValueChange={(next) => pick(typeof next === 'string' ? next : '')}
        >
          <Select.Trigger id={id} variant="bordered" {...state}>
            <Select.Value>
              {(current: unknown) =>
                typeof current === 'string' && current
                  ? nameOf(current)
                  : choice.placeholder && (
                      <span className="text-muted-foreground">{choice.placeholder}</span>
                    )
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
    </FormRow>
  );
};

export const FormGroup = ({
  title,
  hint,
  children,
}: {
  title: string;
  /** What the group is for, said on a wide page. */
  hint?: string;
  children: ReactNode;
}) =>
  use(StackedForm) ? (
    <section className="@container flex min-w-0 flex-col gap-4 rounded-lg border p-4">
      <header className="flex flex-col gap-0.5">
        <h2 className="text-sm font-semibold">{title}</h2>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </header>
      <div className="grid min-w-0 items-start gap-4 @xl:grid-cols-2">{children}</div>
    </section>
  ) : (
    <div className="min-w-0 border-t first:border-t-0">
      <PanelSection title={title} nested>
        <div className="flex min-w-0 flex-col gap-3">{children}</div>
      </PanelSection>
    </div>
  );
