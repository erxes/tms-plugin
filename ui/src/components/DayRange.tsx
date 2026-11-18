import { DatePicker, toIsoDay } from 'erxes-ui';
import { useTranslation } from 'react-i18next';

type Range = { from: string; to: string };

const dayOf = (value: string) => (value ? new Date(`${value}T00:00:00`) : undefined);

export const DayRange = ({
  value,
  onChange,
}: {
  value: Range;
  onChange: (next: Range) => void;
}) => {
  const { t } = useTranslation('tms');

  return (
    <div className="w-64">
      <DatePicker
        mode="range"
        placeholder={t('Pick dates')}
        clearLabel={t('Clear')}
        value={{ from: dayOf(value.from), to: dayOf(value.to) }}
        defaultMonth={dayOf(value.from)}
        onChange={(picked) => {
          if (!picked || picked instanceof Date || Array.isArray(picked)) return;

          onChange({
            from: picked.from ? toIsoDay(picked.from) : '',
            to: picked.to ? toIsoDay(picked.to) : '',
          });
        }}
      />
    </div>
  );
};
