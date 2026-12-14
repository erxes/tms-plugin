import { Checkbox, ChoiceboxGroup, Label, Select } from 'erxes-ui';
import type { AriaAttributes } from 'react';
import { useTranslation } from 'react-i18next';
import type { Field, Option } from './model.ts';

const BLANK = 'mto:no-answer';

export type ControlState = Pick<
  AriaAttributes,
  'aria-labelledby' | 'aria-describedby' | 'aria-invalid' | 'aria-required'
>;

type ChoiceProps = {
  id: string;
  selected: string;
  options: Option[];
  onChange: (value: string) => void;
  control: ControlState;
};

export const TILE =
  'flex min-w-0 items-start gap-2.5 rounded-sm border px-3 py-2.5 transition-colors hover:border-primary/50 has-data-checked:border-primary has-data-checked:bg-primary/10 has-data-disabled:opacity-50';

const withSelected = (options: Option[], selected: string) =>
  selected && !options.some(({ value }) => value === selected)
    ? [{ value: selected, label: selected }, ...options]
    : options;

export const Choice = ({
  id,
  selected,
  options,
  onChange,
  control,
  location,
}: ChoiceProps & { location?: Field['location'] }) => {
  const { t } = useTranslation('tms');
  const choices = withSelected(options, selected);

  const parent =
    location === 'district'
      ? t('Choose a city or aimag first')
      : location === 'khoroo'
        ? t('Choose a district or soum first')
        : undefined;

  const waiting = !choices.length && Boolean(parent);
  const placeholder = waiting ? parent : t('Choose an answer');

  return (
    <Select
      disabled={waiting}
      value={selected || BLANK}
      onValueChange={(value) => onChange(value === BLANK || !value ? '' : value)}
    >
      <Select.Trigger id={id} variant="bordered" {...control}>
        <Select.Value placeholder={placeholder} />
      </Select.Trigger>
      <Select.Content>
        <Select.Item value={BLANK}>{placeholder}</Select.Item>
        {choices.map(({ value, label }) => (
          <Select.Item key={value} value={value} className="h-auto whitespace-normal">
            {label}
          </Select.Item>
        ))}
      </Select.Content>
    </Select>
  );
};

export const RadioChoice = ({ id, selected, options, onChange, control }: ChoiceProps) => {
  const choices = withSelected(options, selected);
  const stacked = choices.some(({ label }) => label.length > 30);

  return (
    <ChoiceboxGroup
      id={id}
      {...control}
      value={selected}
      direction={stacked ? 'column' : 'row'}
      onValueChange={(value) => onChange(value)}
    >
      {choices.map(({ value, label }) => (
        <ChoiceboxGroup.Item key={value} value={value}>
          <span className="wrap-break-word">{label}</span>
        </ChoiceboxGroup.Item>
      ))}
    </ChoiceboxGroup>
  );
};

export const MultipleChoice = ({
  id,
  options,
  selected,
  onChange,
  control,
}: {
  id: string;
  options: Option[];
  selected: string[];
  onChange: (values: string[]) => void;
  control: ControlState;
}) => (
  <fieldset
    id={id}
    className="grid gap-2"
    aria-labelledby={control['aria-labelledby']}
    aria-describedby={control['aria-describedby']}
    aria-invalid={control['aria-invalid']}
  >
    {options.map((option, index) => (
      <div key={option.value} className={TILE}>
        <Checkbox
          id={`${id}-${index}`}
          checked={selected.includes(option.value)}
          onCheckedChange={(checked) =>
            onChange(
              checked
                ? [...selected, option.value]
                : selected.filter((item) => item !== option.value),
            )
          }
          className="mt-0.5 shrink-0"
        />
        <Label htmlFor={`${id}-${index}`} variant="plain" className="flex-1 wrap-break-word">
          {option.label}
        </Label>
      </div>
    ))}
  </fieldset>
);
