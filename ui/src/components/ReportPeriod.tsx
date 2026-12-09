import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { isoDay } from '~/lib/format.ts';
import { type DayPeriod, DayRange } from './DayRange.tsx';

export type ReportRange = DayPeriod;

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
      <DayRange value={range} onChange={setRange} />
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
