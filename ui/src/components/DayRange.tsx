import { DatePicker, toIsoDay } from 'erxes-ui';
import { useTranslation } from 'react-i18next';

/** A period of whole days, as ISO dates; either is empty until picked. */
export interface DayPeriod {
  from: string;
  to: string;
}

const dayOf = (value: string) => (value ? new Date(`${value}T00:00:00`) : undefined);

/** Picks a period of days for a report or a dashboard. */
export const DayRange = ({
  value,
  onChange,
}: {
  value: DayPeriod;
  onChange: (next: DayPeriod) => void;
}) => {
  const { t } = useTranslation('tms');

  return (
    <div className="w-64">
      <DatePicker
        mode="range"
        aria-label={t('Report period')}
        placeholder={t('Pick dates')}
        clearLabel={t('Clear')}
        value={{ from: dayOf(value.from), to: dayOf(value.to) }}
        defaultMonth={dayOf(value.from)}
        onChange={(picked) => {
          if (picked instanceof Date || Array.isArray(picked)) return;

          // Cleared: no period until both days are picked again.
          onChange({
            from: picked?.from ? toIsoDay(picked.from) : '',
            to: picked?.to ? toIsoDay(picked.to) : '',
          });
        }}
      />
    </div>
  );
};
