import type { Icon } from '@tabler/icons-react';
import {
  Combobox,
  Command,
  Input,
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

export type Named = { label: string; name: string; icon: Icon; hint?: string };

export const FormErrors = createContext<Record<string, string>>({});

/** True inside a form the member may look at but not change. */
export const FormReadOnly = createContext(false);

/** The problems the last submit found, by field name. */
export const useErrors = () => use(FormErrors);

export const useError = (name: string) => useErrors()[name];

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
    <PanelFormRow
      label={label}
      icon={icon}
      hint={hint}
      htmlFor={id}
      required={required}
      error={useError(name)}
    >
      <span ref={marker} hidden />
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
          disabled={readOnly}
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
    <div className="flex min-w-0 flex-col gap-3">{children}</div>
  </PanelSection>
);
