import { IconCalendarMonth } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button, Calendar, toIsoDay, useFormat } from 'erxes-ui';
import { parseAsIsoDate, useQueryState } from 'nuqs';
import { useTranslation } from 'react-i18next';
import { ErrorText, Page } from '~/components/Page.tsx';
import { orpc } from '~/orpc.ts';
import { DepartureAgenda } from './DepartureAgenda.tsx';

const MonthDays = ({
  selected,
  today,
  starts,
  select,
}: {
  selected: Date;
  today?: Date;
  starts: Map<string, number>;
  select: (day: Date) => void;
}) => {
  const { t } = useTranslation('tms');
  const format = useFormat();

  return (
    <Calendar
      mode="single"
      required
      selected={selected}
      today={today}
      month={selected}
      onSelect={select}
      onMonthChange={select}
      captionLayout="label"
      formatters={{
        formatCaption: (day) => format.date(day, t('month-year-format', 'LLLL yyyy')),
        formatDay: (day) => {
          const number = format.number(day.getDate());

          return starts.has(toIsoDay(day)) ? `${number} •` : number;
        },
      }}
      labels={{
        labelDayButton: (day) => {
          const count = starts.get(toIsoDay(day));
          const label = format.date(day, 'PPPP');

          return count ? t('{{date}}, departures: {{count}}', { date: label, count }) : label;
        },
      }}
    />
  );
};

export const DepartureCalendar = () => {
  const { t } = useTranslation('tms');
  const [picked, setPicked] = useQueryState('date', parseAsIsoDate);
  // nuqs represents a date-only URL at UTC midnight. The calendar uses local days.
  const requested = picked ? parseAsIsoDate.serialize(picked) : undefined;
  const month = requested && `${requested.slice(0, 7)}-01`;

  const counts = useQuery({
    ...orpc.departures.calendar.queryOptions({ input: { date: month } }),
    refetchInterval: 60_000,
  });

  const date = requested ?? counts.data?.today;
  const selected = date ? new Date(`${date}T12:00:00`) : undefined;
  const today = counts.data && new Date(`${counts.data.today}T12:00:00`);
  const starts = new Map(counts.data?.days.map((row) => [row.startDate, row.count]));

  const nextDate =
    date &&
    (counts.data?.days.find((day) => day.startDate > date)?.startDate ??
      counts.data?.nextStartDate);

  const select = (day: Date) => void setPicked(new Date(toIsoDay(day)));

  return (
    <Page
      icon={IconCalendarMonth}
      crumbs={[{ label: t('Departure calendar') }]}
      actions={
        <Button variant="outline" size="sm" onClick={() => void setPicked(null)}>
          {t('Today')}
        </Button>
      }
    >
      <div className="flex flex-col items-stretch gap-6 p-4 lg:flex-row lg:items-start">
        <div className="mx-auto w-full max-w-80 shrink-0 rounded-lg border lg:mx-0">
          {selected && (
            <MonthDays selected={selected} today={today} starts={starts} select={select} />
          )}
          {counts.isPending && <output className="block p-3 text-sm">{t('Loading…')}</output>}
          <div className="flex items-center gap-2 border-t px-3 py-2 text-xs text-muted-foreground">
            <span aria-hidden className="size-1.5 rounded-full bg-current" />
            {t('Days with departures')}
          </div>
          <ErrorText error={counts.error} />
          {counts.isError && (
            <Button variant="ghost" size="sm" onClick={() => void counts.refetch()}>
              {t('Retry')}
            </Button>
          )}
        </div>
        {date && (
          <DepartureAgenda
            date={date}
            next={
              nextDate
                ? { day: nextDate, select: () => void setPicked(new Date(nextDate)) }
                : undefined
            }
          />
        )}
      </div>
    </Page>
  );
};
