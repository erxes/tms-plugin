import { IconClock } from '@tabler/icons-react';
import { DatePicker, PanelFormRow, TimeField, toIsoDay } from 'erxes-ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type Named, PICKED, useError } from './Forms.tsx';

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
}) => {
  const { t } = useTranslation('tms');

  return (
    <>
      <input type="hidden" name={name} value={value} {...{ [PICKED]: required ? '' : undefined }} />
      <DatePicker
        placeholder={t('YYYY/MM/DD')}
        clearLabel={t('Clear')}
        value={dayOf(value)}
        defaultMonth={dayOf(value)}
        onChange={(date) => onChange(date instanceof Date ? toIsoDay(date) : '')}
      />
    </>
  );
};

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
  const { t } = useTranslation('tms');
  const id = useId();
  const [day, setDay] = useState(() => defaultValue.slice(0, 10));
  const [time, setTime] = useState(() => defaultValue.slice(11, 16));

  return (
    <>
      <PanelFormRow label={label} icon={icon} hint={hint} error={useError(name)}>
        <input type="hidden" name={name} value={day ? `${day}T${time || '00:00'}` : ''} />
        <DayPicker name={`${name}.day`} value={day} onChange={setDay} />
      </PanelFormRow>
      {day && (
        <PanelFormRow label={t('At')} icon={IconClock} htmlFor={id}>
          <TimeField id={id} value={time} onValueChange={setTime} />
        </PanelFormRow>
      )}
    </>
  );
};
