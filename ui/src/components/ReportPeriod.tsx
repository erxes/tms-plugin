import { DatePicker, toIsoDay } from 'erxes-ui';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { isoDay } from '~/lib/format.ts';

export interface ReportRange {
  from: string;
  to: string;
}

export const ReportPeriod = ({
  fromDays,
  toDays,
  children,
}: {
  fromDays: number;
  toDays: number;
  children: (range: ReportRange) => ReactNode;
}) => {
  const { t } = useTranslation('tms');
  const [range, setRange] = useState(() => ({ from: isoDay(fromDays), to: isoDay(toDays) }));

  return (
    <>
      <div className="w-64">
        <DatePicker
          mode="range"
          aria-label={t('Report period')}
          placeholder={t('Pick dates')}
          clearLabel={t('Clear')}
          value={range}
          onChange={(picked) => {
            if (picked instanceof Date || Array.isArray(picked)) return;

            setRange({
              from: picked?.from ? toIsoDay(picked.from) : '',
              to: picked?.to ? toIsoDay(picked.to) : '',
            });
          }}
        />
      </div>
      {range.from && range.to ? (
        children(range)
      ) : (
        <output className="text-sm text-muted-foreground">
          {t('Select a start and end date to view this period.')}
        </output>
      )}
    </>
  );
};
